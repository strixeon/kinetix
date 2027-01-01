import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { createServer } from "../server.js";
import { chooseModels, readMemory } from "../src/ready.js";

const GB = 2 ** 30;
const BIG = "gemma4:12b";
const LIGHT = "gemma3:4b";
const choose = (options) => chooseModels({ models: [BIG, LIGHT], light: LIGHT, installed: [BIG, LIGHT], loaded: [], memory: { total: 16 * GB, available: 10 * GB }, ...options });

test("the big model stays on a computer with room for it", () => {
  assert.deepEqual(choose(), { models: [BIG, LIGHT], ramWarning: null });
});

test("8 GB, or too little free, puts the light model first and says so", () => {
  for (const memory of [{ total: 8 * GB, available: 8 * GB }, { total: 16 * GB, available: 7 * GB }]) {
    const { models, ramWarning } = choose({ memory });
    assert.deepEqual(models, [LIGHT, BIG]);
    assert.match(ramWarning, /GB of memory.*uses gemma3:4b/);
  }
});

test("memory Ollama already uses counts as free", () => {
  const memory = { total: 16 * GB, available: 1 * GB };
  assert.equal(choose({ memory, loaded: [{ name: BIG, size: 7 * GB }] }).ramWarning, null);
  assert.equal(choose({ memory, loaded: [{ name: "other", size: 7 * GB }] }).ramWarning, null);
  assert.match(choose({ memory: { total: 8 * GB, available: 1 * GB }, loaded: [{ name: BIG, size: 7 * GB }] }).ramWarning, /8 GB/);
});

test("your own MODELS are left alone, and a missing light model is only suggested", () => {
  const memory = { total: 8 * GB, available: 2 * GB };
  assert.deepEqual(choose({ memory, light: null }), { models: [BIG, LIGHT], ramWarning: null });
  const { models, ramWarning } = choose({ memory, installed: [BIG] });
  assert.deepEqual(models, [BIG, LIGHT]);
  assert.match(ramWarning, /ollama pull gemma3:4b/);
});

test("an unreadable amount of free memory changes nothing", async () => {
  assert.equal(choose({ memory: { total: 16 * GB, available: null } }).ramWarning, null);
  const { total, available } = await readMemory();
  assert.ok(total > 0 && available > 0 && available <= total);
});

async function setup(t, { memory = { total: 16 * GB, available: 12 * GB }, installed = [BIG, LIGHT], broken = false } = {}) {
  const calls = [];
  const loaded = [];
  let finish;
  const mayLoad = new Promise((resolve) => { finish = resolve; });
  const ollama = http.createServer(async (req, res) => {
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: installed.map((name) => ({ name })) }));
    if (req.url === "/api/ps") return res.end(JSON.stringify({ models: loaded.map((name) => ({ name, size: GB })) }));
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push([req.url, body]);
    if (req.url === "/api/generate") {
      await mayLoad;
      if (broken) { res.statusCode = 500; return res.end('{"error":"out of memory"}'); }
      loaded.push(body.model);
      return res.end("{}");
    }
    res.end(`${JSON.stringify({ message: { content: '{"lookups":[],"tasks":[],"deadlines":[],"drafts":[]}' }, done: true, done_reason: "stop" })}\n`);
  });
  const listen = async (server) => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => { server.closeAllConnections(); server.close(); });
    return `http://127.0.0.1:${server.address().port}`;
  };
  const config = {
    ollamaUrl: await listen(ollama), models: [BIG, LIGHT], lightModel: LIGHT, speechModel: "ears", keepAlive: "30m", maxInputChars: 50,
    idleTimeoutMs: 1000, totalTimeoutMs: 2000, ffmpeg: "/missing", whisper: "/missing", whisperModel: "/missing",
  };
  const server = createServer({ config, memory: async () => memory });
  const url = await listen(server);
  const post = (path, body) => fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { server, calls, finish, installed, post, config, health: async () => (await fetch(`${url}/api/health`)).json() };
}

test("health goes from warming_up to ready, and a capture waits for the model", async (t) => {
  const { server, health, calls, finish, post, config } = await setup(t);
  const started = server.ready.start();
  while (!calls.length) await new Promise((resolve) => setTimeout(resolve, 5));
  let { status, activeModel, ramWarning } = await health();
  assert.deepEqual([status, activeModel, ramWarning], ["warming_up", BIG, null]);

  const parsed = post("/api/parse", { input: "hi" }).then((res) => res.text());
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(calls.length, 1, "nothing is asked of a model that is still loading");
  finish();
  await started;
  assert.deepEqual(calls[0], ["/api/generate", { model: BIG, keep_alive: "30m" }]);
  assert.equal((await health()).status, "ready");
  const events = (await parsed).trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(events.map((e) => e.type), ["loading", "start", "items", "result"].filter((type) => events.some((e) => e.type === type)));
  assert.equal(events.at(-1).model, BIG);
  assert.deepEqual(config.models, [BIG, LIGHT], "the caller's config is not changed");
});

test("a small computer warms the light model and lists it first", async (t) => {
  const { server, health, calls, finish } = await setup(t, { memory: { total: 8 * GB, available: 6 * GB } });
  finish();
  await server.ready.start();
  const { status, activeModel, ramWarning, models } = await health();
  assert.deepEqual([status, activeModel, models[0].name], ["ready", LIGHT, LIGHT]);
  assert.match(ramWarning, /8 GB/);
  assert.equal(calls[0][1].model, LIGHT);
});

test("a model that will not load is an error, not endless loading", async (t) => {
  const { server, health, finish } = await setup(t, { broken: true });
  t.mock.method(console, "error", () => {});
  finish();
  await server.ready.start();
  assert.equal((await health()).status, "error");
});

test("it recovers once a model is installed", async (t) => {
  const { server, health, finish, installed } = await setup(t, { installed: [] });
  finish();
  await server.ready.start();
  assert.equal((await health()).status, "error");
  installed.push(LIGHT);
  let status;
  for (let i = 0; i < 100 && status !== "ready"; i++) ({ status } = await health());
  assert.equal(status, "ready");
});

test("picking another model loads it", async (t) => {
  const { server, health, finish, post } = await setup(t);
  finish();
  await server.ready.start();
  assert.equal((await post("/api/warm", { model: LIGHT })).status, 200);
  await server.ready.loading()?.done;
  assert.equal((await health()).activeModel, LIGHT);
  await post("/api/warm", { model: "evil" });
  assert.equal((await health()).activeModel, LIGHT);
});
