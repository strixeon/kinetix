import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const env = process.env;
const whisperModel = (name) => join(homedir(), ".whisper", name);

export const config = {
  port: Number(env.PORT ?? 3305),
  ollamaUrl: env.OLLAMA_URL ?? "http://localhost:11434",
  // Preference order. The first installed one is the default, the rest are fallbacks.
  models: (env.MODELS ?? "gemma4:12b,gemma3:4b").split(","),
  // Goes first when memory is short, unless you chose the models yourself.
  lightModel: env.MODELS === undefined ? "gemma3:4b" : null,
  // Speech to text.
  ffmpeg: env.FFMPEG ?? "ffmpeg",
  whisper: env.WHISPER_CLI ?? "whisper-cli",
  // small.en hears names better than base.en, which is used if it is all there is.
  whisperModel: env.WHISPER_MODEL ?? [whisperModel("ggml-small.en.bin"), whisperModel("ggml-base.en.bin")].find((path) => existsSync(path)) ?? whisperModel("ggml-base.en.bin"),
  sttTimeoutMs: 20_000,
  // Transcribes when Whisper is missing. Must accept audio, which Gemma 3 does not.
  speechModel: env.SPEECH_MODEL ?? "gemma4:12b",
  keepAlive: "30m",
  idleTimeoutMs: 12_000, // no output for this long (includes loading the model)
  totalTimeoutMs: 30_000, // per model
  // Live results. None of these needs an account or a key.
  flightsUrl: "https://mcp.kiwi.com",
  hotelsUrl: "https://mcp.trivago.com/mcp",
  weatherUrl: "https://api.open-meteo.com/v1/forecast",
  osmUrl: "https://nominatim.openstreetmap.org/search",
  jobsUrl: "https://mcp.dice.com/mcp",
  remoteJobsUrl: "https://himalayas.app/jobs/api/search",
  pricesUrl: "https://catalog.shopify.com/api/ucp/mcp",
  // Shopify only answers apps that link to a public profile: ucp-agent.json in this
  // repository, at a fixed commit.
  profileUrl: "https://cdn.jsdelivr.net/gh/strixeon/kinetix@83a7016f651ed327d219c0a617bc0a6f6e01dd71/ucp-agent.json",
  wikiUrl: "https://en.wikipedia.org/w/api.php",
  lookupTimeoutMs: 20_000,
  // Buttons that put a card into a Mac app.
  mac: process.platform === "darwin",
  osascript: "/usr/bin/osascript",
  open: "/usr/bin/open",
  maxInputChars: 4000,
  maxAudioBytes: 3_000_000, // Rewind sends 30 s of 48 kHz mono WAV, which is 2.9 MB
};
