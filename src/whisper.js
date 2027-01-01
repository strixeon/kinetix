// Speech to text on this computer: ffmpeg converts whatever the browser recorded,
// whisper-cli transcribes it. Both run on pipes, so no recording touches the disk.
import { correctCities } from "./cities.js";
import { spawn } from "node:child_process";
import { access, constants, open } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";

const RATE = 16_000;
const PLACES = [...(process.env.PATH ?? "").split(delimiter), "/opt/homebrew/bin", "/usr/local/bin"];

async function findProgram(name) {
  for (const path of isAbsolute(name) ? [name] : PLACES.map((dir) => join(dir, name))) {
    if (await access(path, constants.X_OK).then(() => true, () => false)) return path;
  }
  return null;
}

// Looks inside the file: a saved web page is a common failed model download.
async function isModel(path) {
  const file = await open(path).catch(() => null);
  if (!file) return false;
  try {
    const { buffer } = await file.read(Buffer.alloc(4), 0, 4, 0);
    return buffer.toString("latin1") === "lmgg";
  } finally {
    await file.close();
  }
}

// { ffmpeg, whisper }: paths, or null for what is missing.
export async function findTools({ ffmpeg, whisper, whisperModel }) {
  const [converter, cli, model] = await Promise.all([findProgram(ffmpeg), findProgram(whisper), isModel(whisperModel)]);
  return { ffmpeg: converter, whisper: model ? cli : null };
}

function run(program, args, input, { signal, sttTimeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { signal: AbortSignal.any([signal, AbortSignal.timeout(sttTimeoutMs)]), stdio: ["pipe", "pipe", "ignore"] });
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stdin.on("error", () => {}); // it quit early; the exit code says why
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`${program.split("/").at(-1)} failed`))));
    child.stdin.end(input);
  });
}

// 16 kHz, 16-bit, mono.
export const toPcm = (audio, ffmpeg, options) =>
  run(ffmpeg, ["-loglevel", "error", "-i", "pipe:0", "-ar", String(RATE), "-ac", "1", "-f", "s16le", "pipe:1"], audio, options);

// Length, and the RMS (0 to 1) of the loudest 50 ms.
export function measure(pcm) {
  const size = RATE / 20;
  const samples = Math.floor(pcm.length / 2);
  let loudest = 0;
  for (let at = 0; at + size <= samples; at += size) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += (pcm.readInt16LE(i * 2) / 32768) ** 2;
    loudest = Math.max(loudest, Math.sqrt(sum / size));
  }
  return { seconds: samples / RATE, loudest };
}

// Adds silence on both sides: words that touch the edge are often misheard.
export function toWav(pcm, silence = 1) {
  const body = Buffer.concat([Buffer.alloc(RATE * 0.3 * 2 * silence), pcm, Buffer.alloc(RATE * 0.5 * 2 * silence)]);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + body.length, 4); head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write("data", 36); head.writeUInt32LE(body.length, 40);
  return Buffer.concat([head, body]);
}

// Reads Whisper back into memory. On a full machine it is dropped between uses, and
// loading it again took 8 seconds in testing, against 0.3 once it is there.
export async function warmWhisper(config) {
  const { whisper } = await findTools(config);
  if (whisper) await runWhisper(toWav(Buffer.alloc(RATE)), whisper, { ...config, signal: new AbortController().signal });
}

async function hear(wav, whisper, options, hint) {
  // With audio on stdin, whisper-cli prints nothing unless a text output is requested.
  const args = ["-m", options.whisperModel, "-nt", "-np", "-otxt", ...(hint ? ["--prompt", hint] : []), "-f", "-"];
  const text = (await run(whisper, args, wav, options)).toString("utf8");
  // It describes noise in brackets, such as [BLANK_AUDIO] or (machine whirring).
  return text.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

// Whisper's own alignment gives each word a time about 0.3 s after it began. Against 180
// recordings with one stressed word, this placed far more of them than its usual timings.
const LATE_MS = 300;

// When each word was spoken, in ms: [{ text, start, end }].
export async function timeWords(wav, whisper, options) {
  const model = options.whisperModel.match(/ggml-([a-z]+(?:\.en)?)\.bin$/)?.[1];
  if (!model) return [];
  const args = ["-m", options.whisperModel, "-np", "-nfa", "-dtw", model, "-ml", "1", "-sow", "-ojf", "-f", "-"];
  const { transcription } = JSON.parse((await run(whisper, args, wav, options)).toString("utf8"));
  const words = transcription.filter((word) => /[\p{L}\p{N}]/u.test(word.text))
    .map((word) => ({ text: word.text.trim(), start: Math.max(0, word.tokens.find((token) => token.t_dtw >= 0)?.t_dtw * 10 - LATE_MS) }));
  const seconds = (wav.length - 44) / (RATE * 2);
  return words.some((word) => Number.isNaN(word.start)) ? [] : words.map((word, i) => ({ ...word, end: Math.max(word.start + 60, words[i + 1]?.start ?? seconds * 1000) }));
}

export async function runWhisper(wav, whisper, options) {
  const text = await hear(wav, whisper, options);
  try {
    return await correctCities(text, (hint) => hear(wav, whisper, options, hint));
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return text; // the first hearing is still good
  }
}
