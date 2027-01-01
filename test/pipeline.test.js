import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { createServer } from "../server.js";
import { schema } from "../src/task.js";
import { validate } from "../src/validate.js";

const RESULT = {
  lookups: [{ title: "Lyon to Oslo", kind: "flights", topic: "flights", from: "Lyon", place: "Oslo", when: "2027-01-08" }],
  tasks: [{ title: "Book flight", priority: "high", due: "" }, { title: "Buy milk", priority: "normal", due: "" }],
  deadlines: [{ event: "Deck", when: "2027-01-08", iso_hint: null }],
  drafts: [{ recipient: "Anna", channel: "message", body: 'Say "hi" {now}' }],
};
const GOOD = JSON.stringify(RESULT);

async function listen(server, t) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

// replies: model -> text, HTTP status, "hang", or { text, reason }
async function setup(t, replies) {
  const calls = [];
  const fake = http.createServer(async (req, res) => {
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: Object.keys(replies).map((name) => ({ name })) }));
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push(body);
    let reply = replies[body.model] ?? 404;
    if (reply === "hang") return;
    if (typeof reply === "number") { res.statusCode = reply; return res.end("{}"); }
    if (typeof reply === "string") reply = { text: reply, reason: "stop" };
    for (const piece of reply.text.match(/[\s\S]{1,7}/g)) res.write(`${JSON.stringify({ message: { content: piece } })}\n`);
    res.end(`${JSON.stringify({ done: true, done_reason: reply.reason })}\n`);
  });
  const config = {
    ollamaUrl: await listen(fake, t), keepAlive: "1m", maxInputChars: 50, maxAudioBytes: 100,
    idleTimeoutMs: 150, totalTimeoutMs: 1000, models: ["big", "small"], speechModel: "ears",
  };
  const url = await listen(createServer({ config }), t);
  const post = (input, model) => fetch(`${url}/api/parse`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input, model }),
  });
  const parse = async (...args) => (await (await post(...args)).text()).trim().split("\n").map((line) => JSON.parse(line));
  return { url, post, parse, calls };
}

test("streams growing, schema-valid items, then the result", async (t) => {
  const { parse, calls } = await setup(t, { big: GOOD });
  const events = await parse("hi");
  assert.equal(events[0].type, "start");
  const sizes = events.filter((e) => e.type === "items").map((e) => {
    assert.equal(validate(schema, e.data), null);
    return e.data.lookups.length + e.data.tasks.length + e.data.deadlines.length + e.data.drafts.length;
  });
  assert.deepEqual([...new Set(sizes)], [1, 2, 3, 4, 5]);
  const result = events.at(-1);
  assert.equal(result.model, "big");
  assert.equal(result.data.deadlines[0].iso_hint, "2027-01-08");
  assert.deepEqual(result.data.lookups, [{ ...RESULT.lookups[0], iso_hint: "2027-01-08" }]);
  assert.deepEqual(result.data.drafts, RESULT.drafts);
  assert.deepEqual(calls[0].format, schema);
});

test("the chosen model goes first; unknown names are ignored", async (t) => {
  const { parse } = await setup(t, { big: GOOD, small: GOOD });
  assert.equal((await parse("hi", "small")).at(-1).model, "small");
  assert.equal((await parse("hi", "evil")).at(-1).model, "big");
});

for (const [name, reply] of Object.entries({
  "malformed JSON": '{"tasks":[{"title":"a","pri',
  "wrong shape": '{"answer":"yes"}',
  "bad enum": JSON.stringify({ ...RESULT, tasks: [{ title: "x", priority: "low", due: "" }] }),
  "server error": 500,
  "missing model": 404,
  "hang": "hang",
})) {
  test(`falls through to the next model: ${name}`, async (t) => {
    const { parse } = await setup(t, { big: reply, small: GOOD });
    const result = (await parse("hi")).at(-1);
    assert.equal(result.model, "small");
    assert.equal(result.attempts.length, 1);
  });
}

test("output cut off by the token limit keeps the finished items", async (t) => {
  const { parse } = await setup(t, { big: { text: GOOD.slice(0, GOOD.indexOf("Buy")), reason: "length" } });
  const result = (await parse("hi")).at(-1);
  assert.equal(result.truncated, true);
  assert.equal(result.data.tasks.length, 1);
});

test("all models failing still gives a schema-valid, not-ok result", async (t) => {
  const { parse } = await setup(t, { big: "hang", small: "nope" });
  const result = (await parse("hi")).at(-1);
  assert.equal(result.ok, false);
  assert.equal(validate(schema, result.data), null);
});

test("a task with a due date is also a deadline, once", async (t) => {
  const data = {
    ...RESULT,
    tasks: [{ title: "Send investor deck", priority: "high", due: "Friday" }, { title: "Buy milk", priority: "normal", due: "today" }],
    deadlines: [{ event: "Send the deck", when: "friday", iso_hint: null }, { event: "Rehearsal", when: "Friday", iso_hint: null }],
  };
  const { parse } = await setup(t, { big: JSON.stringify(data) });
  const { data: result } = (await parse("deck and rehearsal friday, buy milk")).at(-1);
  assert.deepEqual(result.deadlines.map((d) => d.event), ["Send investor deck", "Rehearsal"]);
  assert.match(result.deadlines[0].iso_hint, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(result.tasks[1].due, "", "nobody said today");
});

test("drops dates nobody said", async (t) => {
  const data = { ...RESULT, deadlines: [{ event: "Buy milk", when: "today", iso_hint: null }, { event: "Deck", when: "by Friday", iso_hint: null }] };
  const { parse } = await setup(t, { big: JSON.stringify(data) });
  const result = (await parse("buy milk, deck by friday")).at(-1);
  assert.deepEqual(result.data.deadlines.map((d) => d.event), ["Deck"]);
});

test("rejects bad input without calling a model", async (t) => {
  const { url, post, calls } = await setup(t, { big: GOOD });
  for (const input of ["  ", "x".repeat(51), 42]) assert.equal((await post(input)).status, 400);
  assert.equal((await fetch(`${url}/api/parse`, { method: "POST", body: '{"input":"hi"}' })).status, 415);
  assert.equal(calls.length, 0);
});

test("rejects non-local Host headers", async (t) => {
  const { url } = await setup(t, {});
  const [res] = await once(http.get(url, { headers: { host: "evil.example" } }), "response");
  res.resume();
  assert.equal(res.statusCode, 403);
});
