// Measures Kinetix on real recordings, all on this computer.
//
//   npm run eval:human -- --record    read the sentences in script.json aloud
//   npm run eval:human                score the clips in evals/clips
//   npm run eval:human -- <folder>    score another folder with a manifest.json
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { config } from "../src/config.js";
import { realDate } from "../src/dates.js";
import { extract, hearStress, transcribe } from "../src/infer.js";
import { listModels, load } from "../src/ollama.js";
import { readMemory } from "../src/ready.js";
import { validate } from "../src/validate.js";
import { findTools, warmWhisper } from "../src/whisper.js";
import { scoreClip, summarize, toMarkdown } from "./score.js";

const text = { type: "string", minLength: 1, maxLength: 1000 };
const texts = { type: "array", items: text };
const MANIFEST = {
  type: "object",
  properties: {
    voice: text,
    day: text, // the day the clips count as spoken on, so that "Friday" always means the same date
    clips: { type: "array", minItems: 1, items: { type: "object", properties: { file: text, text, stressed: texts, city: texts, date: text }, required: ["file", "text", "stressed"] } },
  },
  required: ["day", "clips"],
};

const stop = (message) => { console.error(message); process.exit(1); };
const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const signal = new AbortController().signal;

async function readManifest(path) {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    stop(error.code === "ENOENT" ? `There is no ${path}. To record clips, run: npm run eval:human -- --record` : `${path}: ${error.message}`);
  }
  for (const clip of manifest?.clips ?? []) if (typeof clip?.city === "string") clip.city = [clip.city];
  const problem = validate(MANIFEST, manifest)
    ?? (realDate(manifest.day) ? null : "$.day: not a date like 2027-01-04")
    ?? manifest.clips.map((clip) => (basename(clip.file) !== clip.file || extname(clip.file).toLowerCase() !== ".wav" ? `${clip.file}: has to be the name of a .wav file in the same folder` : clip.date && !realDate(clip.date) ? `${clip.file}: date is not like 2027-01-04` : null)).find(Boolean);
  if (problem) stop(`${path}: ${problem}`);
  manifest.clips.forEach((clip) => { clip.city ??= []; });
  return manifest;
}

/* Recording */

async function recordOne(ffmpeg, file) {
  const input = process.platform === "darwin" ? ["-f", "avfoundation", "-i", ":default"] : ["-f", "pulse", "-i", "default"];
  const child = spawn(ffmpeg, ["-y", "-loglevel", "error", ...input, "-ac", "1", "-ar", "48000", "-t", "30", file], { stdio: ["pipe", "ignore", "inherit"] });
  const ended = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  return { ended, end: () => { if (child.exitCode === null) child.stdin.end("q"); return ended; } };
}

async function record(folder) {
  const { ffmpeg } = await findTools(config);
  if (!ffmpeg) stop("ffmpeg is not installed.");
  const script = await readManifest(here("script.json"));
  await mkdir(folder, { recursive: true });
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  // Written after each clip, so that stopping halfway keeps what there is.
  const path = join(folder, "manifest.json");
  const clips = await readFile(path, "utf8").then((raw) => JSON.parse(raw).clips, () => []);
  console.log("Press Enter to start each sentence and Enter again to stop. Lean on the words in capitals, and read the rest as you normally would. Type s to skip.\n");
  for (const [i, clip] of script.clips.entries()) {
    if (clips.some((c) => c.file === clip.file)) { console.log(`${i + 1}. ${clip.file} is already recorded.`); continue; }
    const shown = clip.text.split(" ").map((word) => (clip.stressed.includes(word.replace(/[^\p{L}\p{N}]+$/u, "")) ? word.toUpperCase() : word)).join(" ");
    const answer = await ask.question(`${i + 1} of ${script.clips.length}: ${shown}${clip.stressed.length ? "" : "\n(read it evenly, with no word standing out)"}\n[Enter to start] `);
    if (answer.trim().toLowerCase() === "s") continue;
    const recording = await recordOne(ffmpeg, join(folder, clip.file));
    await ask.question("Recording. [Enter to stop] ");
    if (await recording.end()) stop("The microphone did not record. Allow it for this terminal in System Settings, Privacy & Security, Microphone.");
    clips.push(clip);
    await writeFile(path, `${JSON.stringify({ voice: "human", day: script.day, clips }, null, 2)}\n`);
  }
  ask.close();
  console.log(`\n${clips.length} clips in ${folder}. They stay on this computer, and Git ignores them.`);
}

/* Scoring */

async function runClip(clip, folder, now) {
  const audio = await readFile(join(folder, clip.file));
  const heard = await transcribe({ config, audio, signal });
  if (heard.engine !== "whisper") throw new Error("Whisper did not transcribe it");
  // At the same time, as in the app.
  const [found, words] = await Promise.all([
    extract({ config, input: heard.text, preferred: config.models[0], signal, emit: () => {}, now }),
    hearStress({ config, audio, text: heard.text, signal }).catch(() => null),
  ]);
  if (!found.ok) throw new Error(`no model answered: ${found.attempts.map((a) => a.error).join(", ")}`);
  const said = heard.text.split(/\s+/).filter(Boolean);
  return {
    model: found.model,
    ...scoreClip(clip, {
      text: heard.text,
      stressed: words && said.filter((_, i) => words[i]?.[1]),
      data: found.data,
      times: { whisper: heard.ms, ollama: found.ms - found.checkMs, validation: found.checkMs, total: heard.ms + found.ms },
    }),
  };
}

async function score(folder) {
  const manifest = await readManifest(join(folder, "manifest.json"));
  const tools = await findTools(config);
  if (!tools.ffmpeg || !tools.whisper) stop("This needs ffmpeg, whisper-cli and a Whisper model. The README says how to install them.");
  const installed = await listModels(config).catch(() => stop("Ollama is not running."));
  config.models = config.models.filter((name) => installed.includes(name)).slice(0, 1); // one model, so that the times mean something
  if (!config.models.length) stop("No configured Gemma model is installed.");
  console.log(`Loading Whisper and ${config.models[0]}…`);
  await load(config, config.models[0]);
  await warmWhisper(config);

  const [year, month, day] = manifest.day.split("-").map(Number);
  const now = new Date(year, month - 1, day, 9);
  // The first extraction also reads the long prompt into Ollama's cache.
  await extract({ config, input: "Buy milk.", signal, emit: () => {}, now });
  const { total, available } = await readMemory();
  const gb = (bytes) => Math.round((bytes / 2 ** 30) * 10) / 10;
  const results = [];
  for (const [i, clip] of manifest.clips.entries()) {
    let result;
    try {
      result = await runClip(clip, folder, now);
    } catch (error) {
      result = { file: clip.file, error: error.code === "ENOENT" ? "file not found" : error.message };
    }
    results.push(result);
    console.log(`${i + 1}/${manifest.clips.length} ${clip.file}: ${result.error ?? `${result.heard} (${result.times.total} ms)`}`);
  }

  const report = {
    at: new Date().toISOString(),
    voice: manifest.voice ?? "not stated in the manifest",
    models: [...new Set(results.map((r) => r.model).filter(Boolean))],
    whisper: basename(config.whisperModel),
    memory: { totalGb: gb(total), freeGb: available === null ? null : gb(available) }, // with the model loaded
    summary: summarize(results),
    results,
  };
  const markdown = toMarkdown(report);
  await writeFile(join(folder, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(join(folder, "report.md"), markdown);
  console.log(`\n${markdown.split("\n| Clip |")[0]}\nSaved as report.md and report.json in ${folder}`);
  if (report.summary.failed) process.exitCode = 1;
}

const args = process.argv.slice(2);
const folder = args.find((arg) => !arg.startsWith("--")) ?? here("clips");
const unknown = args.find((arg) => arg.startsWith("--") && arg !== "--record");
if (unknown) stop(`Unknown option ${unknown}. Use --record, a folder, or both.`);
await (args.includes("--record") ? record(folder) : score(folder));
