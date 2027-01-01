// Which model to use on this computer, and whether it is in memory yet.
import { execFile } from "node:child_process";
import { freemem, totalmem } from "node:os";
import { promisify } from "node:util";
import { listLoaded, listModels, load } from "./ollama.js";

const GB = 2 ** 30;
const SMALL_COMPUTER = 8 * GB;
const ENOUGH = 7.5 * GB; // what gemma4:12b takes
const RETRY_MS = 30_000;

// macOS keeps memory full on purpose, so os.freemem() reads near zero on a healthy Mac.
// Its own measure of what programs can still have is what Activity Monitor's pressure
// graph is based on. Elsewhere, Node already reports what is available.
export async function readMemory() {
  const total = totalmem();
  if (process.platform !== "darwin") return { total, available: freemem() };
  try {
    const { stdout } = await promisify(execFile)("/usr/sbin/sysctl", ["-n", "kern.memorystatus_level"]);
    const percent = Number(stdout);
    if (percent > 0 && percent <= 100) return { total, available: (total * percent) / 100 };
  } catch { /* the total still counts */ }
  return { total, available: null };
}

// { models, ramWarning }: the models in the order to try them. The light one goes first
// when memory is short. What Ollama already holds counts as free: a loaded model keeps its
// memory, and other models make room.
export function chooseModels({ models, light, installed, loaded, memory }) {
  const first = models.find((name) => installed.includes(name));
  if (!light || !first || first === light) return { models, ramWarning: null };
  const available = memory.available === null ? null : memory.available + loaded.reduce((sum, m) => sum + m.size, 0);
  const small = memory.total <= SMALL_COMPUTER;
  if (!small && (available === null || available >= ENOUGH)) return { models, ramWarning: null };
  const why = small ? `This computer has ${Math.round(memory.total / GB)} GB of memory` : `Only ${(available / GB).toFixed(1)} GB of memory is free`;
  if (!installed.includes(light)) return { models, ramWarning: `${why}, so ${first} may be slow. For a lighter model, run: ollama pull ${light}` };
  return { models: [light, ...models.filter((name) => name !== light)], ramWarning: `${why}, so Kinetix uses ${light}. It is faster here, but less accurate.` };
}

// Keeps track of the model for one server. It may reorder config.models.
export function createReady(config, memory = readMemory) {
  const state = { status: "warming_up", activeModel: null, ramWarning: null };
  let started = false;
  let loading = null; // { model, done } while a model loads
  let retryAt = 0;

  const failed = (wait) => { state.status = "error"; retryAt = Date.now() + wait; };

  // Loads a model unless it is in memory, and keeps it there for longer if it is.
  function warm(name) {
    const model = config.models.includes(name) ? name : state.activeModel;
    if (!model) return Promise.resolve();
    if (loading?.model === model) return loading.done;
    const mine = loading = { model };
    state.activeModel = model;
    mine.done = (async () => {
      try {
        const loaded = await listLoaded(config);
        if (loading === mine && !loaded.some((m) => m.name === model)) state.status = "warming_up";
        await load(config, model);
        if (loading === mine) state.status = "ready";
      } catch (error) {
        console.error(`${model} did not load: ${error.message}`);
        if (loading === mine) failed(RETRY_MS);
      } finally {
        if (loading === mine) loading = null;
      }
    })();
    return mine.done;
  }

  // Resolves with the state once the model is loaded, or could not be.
  async function start() {
    started = true;
    state.status = "warming_up";
    try {
      const [installed, loaded, room] = await Promise.all([listModels(config), listLoaded(config), memory()]);
      const choice = chooseModels({ models: config.models, light: config.lightModel, installed, loaded, memory: room });
      config.models = choice.models;
      state.ramWarning = choice.ramWarning;
      state.activeModel = config.models.find((name) => installed.includes(name)) ?? null;
    } catch {
      state.activeModel = null; // Ollama is not running
    }
    if (state.activeModel) await warm(state.activeModel);
    else failed(0);
    return { ...state };
  }

  return {
    start,
    warm,
    loading: () => loading,
    // For /api/health, which knows what is installed right now (null: Ollama is not
    // running). Picks up again once Ollama or a model appears.
    report(installed) {
      const usable = config.models.some((name) => installed?.includes(name));
      if (!usable) {
        if (started && !loading) failed(0);
        return { ...state, status: "error" };
      }
      if (started && state.status === "error" && !loading && Date.now() >= retryAt) start();
      return { ...state };
    },
  };
}
