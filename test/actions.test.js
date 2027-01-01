import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { access, chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "../server.js";
import { draftUrl } from "../src/actions.js";

// osascript and open are replaced by a script that writes down what it was given.
async function setup(t, { mac = true, fails = "" } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "act-"));
  t.after(() => rm(dir, { recursive: true }));
  const log = join(dir, "log.json");
  const program = join(dir, "program");
  await writeFile(program, `#!${process.execPath}
const fs = require("fs"); const args = process.argv.slice(2); const input = fs.readFileSync(0, "utf8");
if (${JSON.stringify(fails)}) { console.error(${JSON.stringify(fails)}); process.exit(1); }
const file = args.find((a) => a.endsWith(".ics"));
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({ args, input, ics: file && fs.readFileSync(file, "utf8") }));`);
  await chmod(program, 0o755);
  const server = createServer({ config: { models: [], mac, osascript: program, open: program } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (body, path = "/api/execute-action", type = "application/json") => fetch(`${url}${path}`, { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) });
  return { url, post, ran: () => access(log).then(() => true, () => false), given: async () => JSON.parse(await readFile(log, "utf8")) };
}

const REMINDER = { action: "reminder", title: "Send deck", priority: "high", date: "2027-01-08", when: "Friday at 3pm" };
const EVENT = { action: "event", title: "Dentist", date: "2027-01-12", when: "9:30am" };
const DRAFT = { action: "draft", channel: "message", recipient: "Anna", body: "Running late" };

test("a reminder gets its title, priority, day and time", async (t) => {
  const { post, given } = await setup(t);
  assert.equal((await post(REMINDER)).status, 200);
  assert.deepEqual((await given()).args, ["-", "Send deck", "yes", "2027", "1", "8", String(15 * 3600)]);
  await post({ ...REMINDER, priority: "normal", when: "Friday" });
  assert.deepEqual((await given()).args.slice(2), ["no", "2027", "1", "8", ""], "no time: all day");
  await post({ ...REMINDER, date: null, when: "" });
  assert.deepEqual((await given()).args.slice(3), ["", "", "", ""]);
});

test("what was said never becomes part of the script", async (t) => {
  const { post, given } = await setup(t);
  await post(REMINDER);
  const { input } = await given();
  const title = '" & (do shell script "touch /tmp/x") & "\n-e $(id) `id`';
  await post({ ...REMINDER, title });
  const evil = await given();
  assert.equal(evil.args[1], title);
  assert.equal(evil.input, input);
});

test("an event opens in Calendar as a file", async (t) => {
  const { post, given } = await setup(t);
  assert.equal((await post(EVENT)).status, 200);
  const { args, ics } = await given();
  assert.deepEqual(args.slice(0, 2), ["-b", "com.apple.iCal"]);
  assert.match(ics, /DTSTART:20270112T093000/);
  assert.match(ics, /SUMMARY:Dentist/);
  await rm(join(args[2], ".."), { recursive: true });
});

test("drafts open with the text, and only a real address as the recipient", async (t) => {
  const { post, given } = await setup(t);
  assert.equal((await post(DRAFT)).status, 200);
  assert.deepEqual((await given()).args, ["sms:&body=Running%20late"]);
  assert.equal(draftUrl({ ...DRAFT, recipient: "+1 (305) 555-0100" }), "sms:+13055550100&body=Running%20late");
  assert.equal(draftUrl({ channel: "email", recipient: "Priya", body: "Hi &\nbye?" }), "mailto:?body=Hi%20%26%0D%0Abye%3F");
  assert.equal(draftUrl({ channel: "email", recipient: "a@b.co", body: "x" }), "mailto:a@b.co?body=x");
  assert.equal(draftUrl({ channel: "email", recipient: "a@b.co?bcc=evil@c.co", body: "x" }), "mailto:?body=x");
});

test("anything but an exact action is refused, and nothing runs", async (t) => {
  const { post, ran } = await setup(t);
  for (const body of [
    null, [], "reminder", {}, { action: "shell" }, { action: "constructor" }, { action: ["reminder"] },
    { ...REMINDER, title: "  " }, { ...REMINDER, title: "x".repeat(301) }, { ...REMINDER, priority: "1" }, { ...REMINDER, date: "2027-02-30" }, { ...REMINDER, date: "tomorrow" },
    { ...REMINDER, script: "x" }, { ...EVENT, date: null }, { ...EVENT, when: 5 }, { ...DRAFT, channel: "https" }, { ...DRAFT, body: "" }, { ...DRAFT, recipient: undefined },
  ]) assert.equal((await post(body)).status, 400, JSON.stringify(body));
  assert.equal((await post(REMINDER, undefined, "text/plain")).status, 415);
  assert.equal(await ran(), false);
});

test("other computers get a clear answer, and so does a missing permission", async (t) => {
  assert.equal((await (await setup(t, { mac: false })).post(REMINDER)).status, 501);
  const res = await (await setup(t, { fails: "execution error: Not authorized to send Apple events to Reminders. (-1743)" })).post(REMINDER);
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /System Settings/);
});

test("the shortcut reaches the newest open tab", async (t) => {
  const { url, post } = await setup(t);
  const send = async (action) => (await post({ action }, "/api/shortcut")).json();
  assert.deepEqual(await send("listen"), { delivered: false });
  const tabs = [];
  for (let i = 0; i < 2; i++) {
    const [res] = await once(http.get(`${url}/api/shortcut`), "response");
    res.setEncoding("utf8");
    await once(res, "data");
    tabs.push(res);
  }
  const heard = once(tabs[1], "data");
  tabs[0].on("data", () => assert.fail("the older tab heard it too"));
  assert.deepEqual(await send("rewind"), { delivered: true });
  assert.equal((await heard)[0], "data: rewind\n\n");
  assert.equal((await post({ action: "erase" }, "/api/shortcut")).status, 400);
  assert.equal((await post({ action: "listen" }, "/api/shortcut", "text/plain")).status, 415);
});

test("a website's link cannot start the microphone", async (t) => {
  const { url } = await setup(t);
  const visit = async (site) => {
    const [res] = await once(http.get(`${url}/?action=listen`, { headers: site ? { "sec-fetch-site": site } : {} }), "response");
    res.resume();
    return [res.statusCode, res.headers.location];
  };
  for (const site of ["cross-site", "same-site", null]) assert.deepEqual(await visit(site), [302, "/"]);
  assert.equal((await visit("none"))[0], 200);
});
