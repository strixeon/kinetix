import http from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { act, checkAction } from "./src/actions.js";
import { config as defaultConfig } from "./src/config.js";
import { isoDate } from "./src/dates.js";
import { EmptyRecording, extract, hearStress, transcribe } from "./src/infer.js";
import { findHome, lookUp } from "./src/lookup.js";
import { listModels } from "./src/ollama.js";
import { createReady } from "./src/ready.js";
import { findTools, warmWhisper } from "./src/whisper.js";

const JS = "text/javascript; charset=utf-8";
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", JS],
  "/audio.js": ["audio.js", JS],
  "/ics.js": ["ics.js", JS],
  "/lookup.js": ["lookup.js", JS],
  "/store.js": ["store.js", JS],
  "/memory.js": ["memory.js", JS],
  "/stress.js": ["stress.js", JS],
  "/voice.js": ["voice.js", JS],
  "/inter.woff2": ["inter.woff2", "font/woff2"],
  "/geist.woff2": ["geist.woff2", "font/woff2"],
  "/geist-mono.woff2": ["geist-mono.woff2", "font/woff2"],
  "/manrope.woff2": ["manrope.woff2", "font/woff2"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
};
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const SHORTCUTS = new Set(["listen", "rewind"]);
const TRUSTED = new Set(["none", "same-origin"]); // typed or opened by a program, or by Kinetix

const isPosition = (at) => Math.abs(at?.lat) <= 90 && Math.abs(at?.lon) <= 180 && [at.lat, at.lon].every(Number.isFinite);
const readHome = (at) => (isPosition(at) ? { lat: at.lat, lon: at.lon, name: String(at.name).slice(0, 100), area: String(at.area).slice(0, 150) } : null);

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Aborts when the browser goes away, so Ollama stops generating.
function closeSignal(res) {
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  return abort.signal;
}

export function createServer({ config: given = defaultConfig, memory } = {}) {
  const config = { ...given };
  const ready = createReady(config, memory);
  const pages = new Set(); // open tabs waiting for the global shortcut

  async function health(res) {
    let installed = null;
    try {
      installed = await listModels(config);
    } catch { /* reported as ollama: false */ }
    const tools = await findTools(config);
    const gemma = tools.ffmpeg && installed?.includes(config.speechModel);
    sendJson(res, 200, {
      ollama: installed !== null,
      models: config.models.map((name) => ({ name, installed: Boolean(installed?.includes(name)) })),
      speech: tools.ffmpeg && tools.whisper ? "whisper" : gemma ? "gemma" : null, // null: up to the browser
      actions: Boolean(config.mac),
      ...ready.report(installed), // status, activeModel, ramWarning
    });
  }

  // Requiring these content types forces a CORS preflight, so other sites cannot
  // post here.
  const hasType = (req, type) => req.headers["content-type"]?.startsWith(type);

  // Responds with one JSON event per line: loading?, start, items..., result.
  async function parse(req, res) {
    if (!hasType(req, "application/json")) return sendJson(res, 415, { error: "Expected JSON." });
    let body;
    try {
      body = JSON.parse((await readBody(req, 32_768)).toString("utf8"));
    } catch {
      return sendJson(res, 400, { error: "Could not read the request." });
    }
    const { input, model } = body ?? {};
    if (typeof input !== "string" || !input.trim()) return sendJson(res, 400, { error: "Input is empty." });
    if (input.length > config.maxInputChars) {
      return sendJson(res, 400, { error: `Input is over ${config.maxInputChars} characters.` });
    }
    res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
    const emit = (event) => res.write(`${JSON.stringify(event)}\n`);
    const signal = closeSignal(res);
    // A cold model can take longer to load than extract() waits for an answer.
    const loading = ready.loading();
    if (loading) {
      emit({ type: "loading", model: loading.model });
      await Promise.race([loading.done, new Promise((resolve) => { signal.addEventListener("abort", resolve); })]);
    }
    emit(await extract({ config, input: input.trim(), preferred: model, signal, emit }));
    res.end();
  }

  async function lookup(req, res) {
    if (!hasType(req, "application/json")) return sendJson(res, 415, { error: "Expected JSON." });
    let item;
    try {
      const body = JSON.parse((await readBody(req, 8192)).toString("utf8"));
      const text = (key) => String(body[key] ?? "").trim().slice(0, 100);
      item = { kind: text("kind"), topic: text("topic"), from: text("from"), place: text("place"), iso_hint: /^\d{4}-\d{2}-\d{2}$/.test(body.iso_hint) ? body.iso_hint : null, starter: body.starter === true, question: String(body.question ?? "").slice(0, 200), model: text("model") };
      const home = body.near === true && !item.place ? readHome(body.home) : null;
      if (home) item.home = home;
    } catch {
      return sendJson(res, 400, { error: "Could not read the request." });
    }
    const signal = closeSignal(res);
    try {
      sendJson(res, 200, await lookUp({ config, item, signal, today: isoDate(new Date()) }));
    } catch (error) {
      if (!signal.aborted) sendJson(res, 502, { error: error.message });
    }
  }

  // Turns a typed city or the browser's position into a place to search around.
  async function locate(req, res) {
    if (!hasType(req, "application/json")) return sendJson(res, 415, { error: "Expected JSON." });
    let at;
    try {
      const body = JSON.parse((await readBody(req, 2048)).toString("utf8"));
      at = typeof body.query === "string" ? { query: body.query.trim().slice(0, 100) } : { lat: body.lat, lon: body.lon };
      if (!at.query && !isPosition(at)) throw new Error("no place");
    } catch {
      return sendJson(res, 400, { error: "Type a city." });
    }
    const signal = closeSignal(res);
    try {
      sendJson(res, 200, await findHome(at, config, signal));
    } catch (error) {
      if (!signal.aborted) sendJson(res, 502, { error: error.message === "fetch failed" ? "Could not reach the map. Check your connection." : error.message });
    }
  }

  async function speech(req, res) {
    if (!hasType(req, "audio/")) return sendJson(res, 415, { error: "Expected audio." });
    const signal = closeSignal(res);
    let audio;
    try {
      audio = await readBody(req, config.maxAudioBytes);
    } catch {
      return sendJson(res, 400, { error: "Recording is too long." });
    }
    try {
      sendJson(res, 200, await transcribe({ config, audio, signal }));
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof EmptyRecording) sendJson(res, 422, { error: error.message });
      else sendJson(res, 502, { error: `Transcription failed: ${error.message}.` });
    }
  }

  // The same recording again, with its transcript in a header.
  async function stress(req, res) {
    if (!hasType(req, "audio/")) return sendJson(res, 415, { error: "Expected audio." });
    const signal = closeSignal(res);
    try {
      const text = decodeURIComponent(req.headers["x-transcript"] ?? "");
      sendJson(res, 200, { words: await hearStress({ config, audio: await readBody(req, config.maxAudioBytes), text, signal }) });
    } catch {
      if (!signal.aborted) sendJson(res, 200, { words: null }); // the cards are fine without it
    }
  }

  // Sent when the talk button goes down, and when another model is picked.
  async function warm(req, res) {
    if (!hasType(req, "application/json")) return sendJson(res, 415, { error: "Expected JSON." });
    let model;
    try {
      ({ model } = JSON.parse((await readBody(req, 1024)).toString("utf8")));
    } catch {
      return sendJson(res, 400, { error: "Could not read the request." });
    }
    ready.warm(model); // reported by /api/health
    await warmWhisper(config).catch(() => {}); // transcribing will report it
    sendJson(res, 200, {});
  }

  // Only the buttons on a card send this.
  async function execute(req, res) {
    if (!hasType(req, "application/json")) return sendJson(res, 415, { error: "Expected JSON." });
    let body;
    try {
      body = JSON.parse((await readBody(req, 32_768)).toString("utf8"));
    } catch {
      return sendJson(res, 400, { error: "Could not read the request." });
    }
    const problem = checkAction(body);
    if (problem) return sendJson(res, 400, { error: problem });
    if (!config.mac) return sendJson(res, 501, { error: "This button needs a Mac." });
    try {
      await act(config, body);
      sendJson(res, 200, { ok: true });
    } catch (error) {
      sendJson(res, 502, { error: error.message });
    }
  }

  // The global shortcut reaches an open tab through here, so that Rewind's memory
  // survives: loading a link would start the page over.
  function waitForShortcut(res) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(":\n\n");
    pages.add(res);
    res.on("close", () => pages.delete(res));
  }

  async function shortcut(req, res) {
    if (!hasType(req, "application/json")) return sendJson(res, 415, { error: "Expected JSON." });
    let action;
    try {
      ({ action } = JSON.parse((await readBody(req, 1024)).toString("utf8")));
    } catch {
      return sendJson(res, 400, { error: "Could not read the request." });
    }
    if (!SHORTCUTS.has(action)) return sendJson(res, 400, { error: "Unknown action." });
    const page = [...pages].at(-1); // the newest, or the one where Rewind was turned on last
    page?.write(`data: ${action}\n\n`);
    sendJson(res, 200, { delivered: Boolean(page) });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = (req.headers.host ?? "").replace(/:\d+$/, "");
      if (!LOCAL_HOSTS.has(host)) return sendJson(res, 403, { error: "Local access only." });

      const { pathname, searchParams } = new URL(req.url, "http://localhost");
      if (req.method === "GET" && pathname === "/api/health") return await health(res);
      if (req.method === "POST" && pathname === "/api/parse") return await parse(req, res);
      if (req.method === "POST" && pathname === "/api/lookup") return await lookup(req, res);
      if (req.method === "POST" && pathname === "/api/locate") return await locate(req, res);
      if (req.method === "POST" && pathname === "/api/warm") return await warm(req, res);
      if (req.method === "POST" && pathname === "/api/execute-action") return await execute(req, res);
      if (req.method === "GET" && pathname === "/api/shortcut") return waitForShortcut(res);
      if (req.method === "POST" && pathname === "/api/shortcut") return await shortcut(req, res);
      if (req.method === "POST" && pathname === "/api/transcribe") return await speech(req, res);
      if (req.method === "POST" && pathname === "/api/stress") return await stress(req, res);
      // A link on some website must not be able to start the microphone.
      if (req.method === "GET" && pathname === "/" && searchParams.has("action") && !TRUSTED.has(req.headers["sec-fetch-site"])) {
        res.writeHead(302, { location: "/", "cache-control": "no-store" });
        return res.end();
      }
      if (req.method === "GET" && FILES[pathname]) {
        const [name, type] = FILES[pathname];
        const body = await readFile(new URL(`./public/${name}`, import.meta.url));
        res.writeHead(200, {
          "content-type": type,
          "cache-control": "no-cache",
          "content-security-policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
        });
        return res.end(body);
      }
      sendJson(res, 404, { error: "Not found." });
    } catch (error) {
      if (res.destroyed) return;
      console.error(error);
      if (!res.headersSent) sendJson(res, 500, { error: "Server error." });
      else res.destroy();
    }
  });
  return Object.assign(server, { ready });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createServer();
  server.listen(defaultConfig.port, "127.0.0.1", async () => {
    console.log(`http://localhost:${defaultConfig.port}`);
    warmWhisper(defaultConfig).catch((error) => console.log(`whisper: ${error.message}`));
    const started = performance.now();
    const { status, activeModel, ramWarning } = await server.ready.start();
    if (ramWarning) console.log(ramWarning);
    console.log(status === "ready" ? `ready: ${activeModel} (${Math.round(performance.now() - started)} ms)` : "no model yet: is Ollama running, with a model installed?");
  });
}
