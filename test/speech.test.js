import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "../server.js";

async function listen(server, t) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

// ffmpeg and whisper-cli are replaced by small scripts: ffmpeg gives one second of
// tone (or silence, or a click), whisper-cli gives fixed text.
async function setup(t, { ffmpeg = true, whisper = ' Hello  there.\n (machine whirring)\n', model = "lmgg...", gemma = '{"transcript":" From Gemma. "}' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "stt-"));
  t.after(() => rm(dir, { recursive: true }));
  const script = async (name, body) => {
    const path = join(dir, name);
    await writeFile(path, `#!${process.execPath}\nconst fs = require("fs"); const input = fs.readFileSync(0);\n${body}`);
    await chmod(path, 0o755);
    return path;
  };
  const missing = join(dir, "missing");
  const calls = [];
  const ollama = http.createServer(async (req, res) => {
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: gemma ? [{ name: "ears" }] : [] }));
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    if (!gemma) { res.statusCode = 404; return res.end("{}"); }
    res.end(`${JSON.stringify({ message: { content: gemma }, done: true, done_reason: "stop" })}\n`);
  });
  const whisperModel = join(dir, "model.bin");
  await writeFile(whisperModel, model);
  const config = {
    ollamaUrl: await listen(ollama, t), keepAlive: "1m", maxAudioBytes: 100, sttTimeoutMs: 5000,
    idleTimeoutMs: 1000, totalTimeoutMs: 2000, models: [], speechModel: "ears", whisperModel,
    ffmpeg: ffmpeg ? await script("ffmpeg", `
      const kind = input.toString(); const pcm = Buffer.alloc(kind === "click" ? 3200 : 32000);
      if (kind !== "silence") for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(Math.round(9000 * Math.sin(i / 20)), i);
      process.stdout.write(pcm);`) : missing,
    whisper: whisper === null ? missing : await script("whisper-cli", whisper === "crash" ? "process.exit(3);" : `
      if (input.toString("latin1", 0, 4) !== "RIFF" || !process.argv.includes("-otxt")) process.exit(4);
      process.stdout.write(${JSON.stringify(whisper)});`),
  };
  const url = await listen(createServer({ config }), t);
  return {
    calls,
    health: async () => (await (await fetch(`${url}/api/health`)).json()).speech,
    stress: (body, text) => fetch(`${url}/api/stress`, { method: "POST", headers: { "content-type": "audio/webm", "x-transcript": encodeURIComponent(text) }, body }),
    speak: (body = "tone", type = "audio/webm") => fetch(`${url}/api/transcribe`, { method: "POST", headers: { "content-type": type }, body }),
  };
}

test("Whisper transcribes, without its notes about noise", async (t) => {
  const { speak, health, calls } = await setup(t);
  assert.equal(await health(), "whisper");
  const result = await (await speak()).json();
  assert.equal(result.text, "Hello there.");
  assert.equal(result.engine, "whisper");
  assert.ok(result.ms > 0);
  assert.equal(calls.length, 0);
});

for (const [name, options] of Object.entries({
  "whisper-cli missing": { whisper: null },
  "model is a saved web page": { model: "<!doctype html>" },
})) {
  test(`Gemma transcribes instead: ${name}`, async (t) => {
    const { speak, health, calls } = await setup(t, options);
    assert.equal(await health(), "gemma");
    const { text, engine } = await (await speak()).json();
    assert.deepEqual([text, engine], ["From Gemma.", "gemma"]);
    assert.equal(Buffer.from(calls[0].messages[1].images[0], "base64").toString("latin1", 0, 4), "RIFF");
  });
}

test("a Whisper crash falls back to Gemma", async (t) => {
  const { speak } = await setup(t, { whisper: "crash" });
  assert.equal((await (await speak()).json()).engine, "gemma");
});

test("with neither, the browser is left to do it", async (t) => {
  const { speak, health } = await setup(t, { whisper: null, gemma: null });
  assert.equal(await health(), null);
  assert.equal((await speak()).status, 502);
  assert.equal(await (await setup(t, { ffmpeg: false })).health(), null);
});

test("a chatty Gemma reply is an error, not a transcript", async (t) => {
  const { speak } = await setup(t, { whisper: null, gemma: "Sure! Paste the transcript." });
  assert.equal((await speak()).status, 502);
});

test("recordings with nothing in them are refused", async (t) => {
  const { speak } = await setup(t);
  for (const [clip, message] of [["silence", /only silence/], ["click", /too short/]]) {
    const res = await speak(clip);
    assert.equal(res.status, 422);
    assert.match((await res.json()).error, message);
  }
  assert.equal((await speak("x".repeat(200))).status, 400);
  assert.equal((await speak("tone", "text/plain")).status, 415);
});

test("stress never fails a capture: it is just unknown", async (t) => {
  const { stress } = await setup(t);
  const res = await stress("tone", "Hello there.");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { words: null });
});
