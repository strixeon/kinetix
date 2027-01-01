import { canRecognize, recognize, record, remember } from "./audio.js";
import { toIcs } from "./ics.js";
import { toLink } from "./lookup.js";
import { load, loadHome, remove, save, saveHome } from "./store.js";
import { leanedOn, leans, weighted } from "./stress.js";
import { createVoice } from "./voice.js";

const PRESETS = {
  "Founder": "Okay so I need to send the investor deck to Marco by Friday, that's urgent. Book flights to Berlin. The demo rehearsal is Thursday at 3pm. And email Priya that we're in for the hackathon and I'll send the team list tomorrow.",
  "Parent": "Dentist for Leo is on January 12th at 9:30am. I need to buy milk. Text Sam that I can do pickup today but I'll be ten minutes late.",
  "Student": "Physics lab report is due next Monday. I really have to start revising chemistry, that's important. Message Jonas and ask if he still has my notes.",
};
const MAX_SECONDS = 30;
const TAIL_MS = 250; // people let go on their last word
const ENGINES = { whisper: "Whisper", gemma: "Gemma", browser: "the browser" };
const KINDS = ["lookups", "tasks", "deadlines", "drafts"];

const $ = (id) => document.getElementById(id);
const unit = document.querySelector(".unit");
const ms = (n) => Math.round(n).toLocaleString("en-US");

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let selected = null; // model name
let speech = null; // "whisper", "gemma", "browser" or null
let job = null; // AbortController while transcribing or parsing
let current = null; // capture shown in the deck
let rewind = null; // the last 30 seconds, while Rewind is on
let onMac = false; // the server can put cards into Mac apps
let loadingModel = false; // the model is not in memory yet

/* Display */

const voice = createVoice($("voice"));

function show(state, message, detail = "") {
  unit.dataset.state = state;
  $("message").textContent = message;
  $("detail").textContent = detail;
  voice.mode(state === "listening" || state === "rewind" ? "live" : state === "busy" ? "busy" : "idle");
  setTalkLabel();
}

// What is on screen: the talk button or the text box, the deck, and the keys that apply.
function setKeys() {
  const typing = !$("form").dataset.off;
  const deck = unit.dataset.view === "deck";
  const working = job !== null;
  $("talk").hidden = deck || typing;
  $("form").hidden = deck || !typing;
  $("send").hidden = deck || !typing || working;
  $("mode").hidden = deck || working;
  $("samples").hidden = deck || working || Boolean(rewind);
  $("rewind").hidden = deck || working || typing || !speech || speech === "browser";
  $("rewind").textContent = rewind ? "Stop" : "Rewind";
  $("next").hidden = !deck && !working;
  $("next").textContent = working ? "Cancel" : "New capture";
  $("latency").hidden = !deck && !working;
}

function setTalkLabel() {
  const labels = { arming: "Opening mic", listening: "0.0", busy: "Working", rewind: "Catch that" };
  $("talk-label").textContent = labels[unit.dataset.state] ?? (speech ? "Hold to Speak" : "Speech unavailable");
}

function setCounts(capture) {
  for (const kind of KINDS) $(`count-${kind}`).textContent = capture[kind].length;
}

function view(name) {
  unit.dataset.view = name;
  $("deck").hidden = name !== "deck";
  setKeys();
  renderHistory();
}

function fail(message) {
  view("capture");
  show("fault", message);
}

/* Cards */

const leanNote = (item) => (item.leaned ? [el("small", { className: "leaned", textContent: `You stressed “${item.leaned}”` })] : []);

// Puts a card into a Mac app. Nothing else calls /api/execute-action.
function appButton(label, done, action) {
  const problem = el("p", { className: "problem", role: "status" });
  const button = el("button", { type: "button", textContent: label });
  button.addEventListener("click", async () => {
    problem.textContent = "";
    button.disabled = true; // a second click would add it twice
    try {
      await postJson("/api/execute-action", action());
      flash(button, done);
    } catch (error) {
      problem.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  return { button, problem };
}

// The date of a task is on its deadline, where it can be corrected.
const deadlineOf = (task, capture) => (task.due ? capture.deadlines.find((d) => d.event === task.title && d.when === task.due) : null);

function taskCard(item, changed, capture) {
  const box = el("input", { type: "checkbox", checked: Boolean(item.done) });
  box.addEventListener("change", () => { item.done = box.checked; changed(); });
  const label = el("label", { className: "task" }, box, el("strong", { textContent: item.title }, ...leanNote(item)));
  if (item.priority === "high") {
    label.dataset.high = "";
    label.append(el("span", { className: "high", textContent: "High" }));
  }
  if (!onMac) return el("li", { className: "item" }, label);
  const { button, problem } = appButton("Add to Reminders", "Added", () => (
    { action: "reminder", title: item.title.slice(0, 300), priority: item.priority, date: deadlineOf(item, capture)?.iso_hint ?? null, when: item.due.slice(0, 200) }));
  return el("li", { className: "item" }, label, el("div", { className: "actions" }, button), problem);
}

function dayBlock(iso) {
  if (!iso) return [el("b", { textContent: "?" }), "No date"];
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return [el("b", { textContent: day }), date.toLocaleDateString("en-US", { month: "short" })];
}

function deadlineCard(item, changed) {
  const day = el("div", { className: "day", ariaHidden: "true" }, ...dayBlock(item.iso_hint));
  const date = el("input", { type: "date", value: item.iso_hint ?? "", ariaLabel: `Date for ${item.event}` });
  const button = el("button", { type: "button", textContent: onMac ? "Download .ics" : "Add to calendar", className: onMac ? "second" : "", disabled: !item.iso_hint });
  const app = onMac ? appButton("Add to Calendar", "Opened", () => ({ action: "event", title: item.event.slice(0, 300), date: item.iso_hint, when: item.when.slice(0, 200) })) : null;
  if (app) app.button.disabled = !item.iso_hint;
  date.addEventListener("change", () => {
    item.iso_hint = date.value || null;
    button.disabled = !item.iso_hint;
    if (app) app.button.disabled = !item.iso_hint;
    day.replaceChildren(...dayBlock(item.iso_hint));
    changed();
  });
  button.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([toIcs(item)], { type: "text/calendar" }));
    const name = item.event.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40);
    el("a", { href: url, download: `${name || "deadline"}.ics` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash(button, "Downloaded");
  });
  return el("li", { className: "item" },
    day,
    el("strong", { textContent: item.event }),
    el("small", { textContent: item.when }),
    ...leanNote(item),
    el("div", { className: "actions" }, date, ...(app ? [app.button] : []), button),
    ...(app ? [app.problem] : []));
}

function draftCard(item) {
  const button = el("button", { type: "button", textContent: "Copy", className: onMac ? "second" : "" });
  const app = onMac ? appButton(item.channel === "email" ? "Open in Mail" : "Open in Messages", "Opened", () => (
    { action: "draft", channel: item.channel, recipient: item.recipient.slice(0, 200), body: item.body.slice(0, 4000) })) : null;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(item.body);
      flash(button, "Copied");
    } catch {
      flash(button, "Copy blocked");
    }
  });
  const to = `${item.channel === "email" ? "Email" : "Message"}${item.recipient ? ` to ${item.recipient}` : ""}`;
  return el("li", { className: "item" },
    el("small", { className: "to", textContent: to }),
    el("p", { className: "body", textContent: item.body }),
    ...leanNote(item),
    el("div", { className: "actions" }, ...(app ? [app.button] : []), button),
    ...(app ? [app.problem] : []));
}

const outside = (label, url, className) => el("a", { className, href: url, target: "_blank", rel: "noopener noreferrer", textContent: `${label} ↗` });

function resultRow({ value, title, detail, url, action }) {
  const row = el("li", {},
    el("div", { className: "what" }, el("b", { textContent: title }), el("span", { textContent: detail })));
  if (value) row.prepend(el("strong", { textContent: value }));
  if (url) row.append(outside(action, url, "small-go"));
  return row;
}

// Results are kept with the capture, so opening it again does not search again.
async function postJson(url, body) {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  } catch (error) {
    throw error instanceof TypeError ? new Error("The local server did not answer.") : error;
  }
}

// About 100 m: close enough to search around, and no more exact than needed.
const roughly = (degrees) => Math.round(degrees * 1000) / 1000;
const position = () => new Promise((resolve, reject) => {
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ lat: roughly(coords.latitude), lon: roughly(coords.longitude) }),
    () => reject(new Error("The browser did not share your location. Type a city instead.")),
    { timeout: 10_000, maximumAge: 600_000 },
  );
});

// Asks where "near me" is, once. The answer stays in this browser.
function askWhere(note, onFound) {
  const input = el("input", { type: "text", placeholder: "City or neighborhood", autocomplete: "off", maxLength: 100 });
  input.setAttribute("aria-label", "Your city or neighborhood");
  const find = async (where) => {
    note.textContent = "Finding you…";
    try {
      const home = await postJson("/api/locate", await where());
      saveHome(home);
      onFound(home);
    } catch (error) {
      note.textContent = error.message;
    }
  };
  const form = el("form", { className: "where" }, input, el("button", { type: "submit", textContent: "Search here" }),
    el("button", { type: "button", textContent: "Use my location", onclick: () => find(position) }));
  form.onsubmit = (event) => {
    event.preventDefault();
    if (input.value.trim()) find(async () => ({ query: input.value.trim() }));
  };
  return form;
}

// "Not Medina? Modena": swaps a city that was misheard, and searches again.
function swapCity(item, city, other) {
  for (const key of ["title", "topic", "question", "from", "place"]) if (item[key]) item[key] = item[key].replaceAll(city, other);
  item.alike = item.alike.map(([name, others]) => (name === city ? [other, [city, ...others.filter((o) => o !== other)]] : [name, others]));
  delete item.found;
}

function lookupCard(item, changed) {
  const alike = (item.alike ?? []).map(([city, others]) => el("p", { className: "near" }, `Not ${city}?`,
    ...others.map((other) => el("button", {
      type: "button",
      textContent: other,
      onclick: () => {
        swapCity(item, city, other);
        card.replaceWith(lookupCard(item, changed));
      },
    }))));
  const note = el("p", { className: "note", role: "status" });
  const where = el("div");
  const rows = el("ul", { className: "results" });
  const lead = el("div", { className: "lead" });
  const showLead = (home) => {
    const { label, url } = toLink(item, home);
    lead.replaceChildren(el("strong", { textContent: item.title }), outside(label, url, "go"));
  };
  const ask = () => {
    note.textContent = "Where are you? Kinetix remembers it on this device.";
    rows.replaceChildren();
    where.replaceChildren(askWhere(note, search));
  };
  const showNear = (home) => where.replaceChildren(el("p", { className: "near" }, `Near ${home.name}. `,
    el("button", { type: "button", textContent: "Change", onclick: ask })));
  const showFound = () => {
    const { source, note: about, items, at } = item.found;
    const time = new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    note.textContent = `${about ? `${about}. ` : ""}${source}, ${time}`;
    rows.replaceChildren(...items.map(resultRow));
  };
  const search = async (home) => {
    showLead(home);
    if (item.near) showNear(home);
    note.textContent = "Searching…";
    try {
      item.found = { ...await postJson("/api/lookup", { ...item, found: undefined, home, model: selected }), at: Date.now(), home };
      showFound();
      changed();
    } catch (error) {
      note.textContent = error.message;
    }
  };
  const card = el("li", { className: "item" }, lead, ...alike, where, note, rows);
  const home = item.found?.home ?? (item.near ? loadHome() : null);
  showLead(home);
  if (item.found) {
    if (home) showNear(home);
    showFound();
  } else if (item.near && !home) ask();
  else search(home);
  return card;
}

function flash(button, text) {
  button.dataset.label ??= button.textContent;
  button.textContent = text;
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = button.dataset.label; }, 1400);
}

const CARDS = { lookups: lookupCard, tasks: taskCard, deadlines: deadlineCard, drafts: draftCard };
const groupOf = (kind) => document.querySelector(`[data-kind="${kind}"]`);

function openDeck(capture) {
  current = capture;
  for (const kind of KINDS) {
    capture[kind] ??= []; // saved before this kind existed
    groupOf(kind).hidden = true;
    groupOf(kind).querySelector("ul").replaceChildren();
    capture[kind].forEach((item) => addCard(capture, kind, item));
  }
  setCounts(capture);
  view("deck");
}

function addCard(capture, kind, item) {
  groupOf(kind).hidden = false;
  groupOf(kind).querySelector("ul").append(CARDS[kind](item, changedIn(capture), capture));
}

function lean(kind, item, leaning) {
  item.leaned = leanedOn(item, leaning);
  if (kind === "tasks" && item.leaned) item.priority = "high";
}

// The stress arrives a moment after the words: they take on weight, and so do the cards.
function setStress(capture, words) {
  if (!words) return;
  capture.stt.words = words;
  const leaning = leans(capture.text, words);
  for (const kind of ["tasks", "deadlines", "drafts"]) {
    capture[kind].forEach((item, i) => {
      if (item.leaned) return;
      lean(kind, item, leaning);
      if (item.leaned && current === capture) groupOf(kind).querySelector("ul").children[i].replaceWith(CARDS[kind](item, changedIn(capture), capture));
    });
  }
  if (current === capture) $("message").replaceChildren(...weighted(capture.text, words));
  changedIn(capture)();
}

// Live results can arrive after the capture was deleted.
const changedIn = (capture) => () => { if (capture.saved && load().some((c) => c.id === capture.id)) save(capture); };

// Streamed results only ever grow, so add what is new and leave the rest alone. The
// one exception is a draft, which gets longer when there is more for the same person.
function merge(capture, data) {
  const leaning = leans(capture.text, capture.stt?.words);
  capture.drafts.forEach((draft, i) => {
    if (!data.drafts[i] || data.drafts[i].body === draft.body) return;
    capture.drafts[i] = { ...data.drafts[i], leaned: leanedOn(data.drafts[i], leaning) };
    groupOf("drafts").querySelector("ul").children[i].replaceWith(draftCard(capture.drafts[i]));
  });
  for (const kind of KINDS) {
    for (const item of data[kind].slice(capture[kind].length)) {
      if (kind === "lookups" && capture.stt?.alike) item.alike = capture.stt.alike.filter(([city]) => [item.place, item.from].includes(city));
      lean(kind, item, leaning);
      capture[kind].push(item);
      addCard(capture, kind, item);
    }
  }
  setCounts(capture);
}

const count = (capture) => KINDS.reduce((sum, kind) => sum + (capture[kind]?.length ?? 0), 0);

// Speech to text and the language model are timed separately.
function showStt(stt) {
  $("stt").hidden = !stt;
  $("llm").hidden = false;
  if (stt) $("stt-ms").textContent = ms(stt.ms);
}

function describe(capture) {
  $("llm-ms").textContent = ms(capture.ms);
  showStt(capture.stt);
  const first = capture.firstMs === null ? "" : `, first card in ${ms(capture.firstMs)} ms`;
  const settled = $("message").textContent === capture.text;
  const words = settled ? [...$("message").childNodes] : weighted(capture.text, capture.stt?.words);
  show("done", capture.text, `${capture.stt ? `Heard by ${ENGINES[capture.stt.engine]}, sorted by ` : ""}${capture.model}${first}`);
  $("message").replaceChildren(...words); // moving the same words does not restart them
}

function renderHistory() {
  const captures = load().filter((c) => $("deck").hidden || c.id !== current?.id);
  $("history").hidden = captures.length === 0 || job !== null;
  $("history").querySelector("ul").replaceChildren(...captures.map((capture) => {
    const when = new Date(capture.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const open = el("button", { type: "button", className: "open" },
      el("span", { textContent: capture.text }),
      el("small", { textContent: `${when}, ${count(capture)} ${count(capture) === 1 ? "item" : "items"}` }));
    open.addEventListener("click", () => { openDeck(capture); describe(capture); scrollTo(0, 0); });
    const drop = el("button", { type: "button", className: "delete", textContent: "Delete", ariaLabel: `Delete ${capture.text.slice(0, 40)}` });
    drop.addEventListener("click", () => { remove(capture.id); renderHistory(); });
    return el("li", {}, open, drop);
  }));
}

/* Parsing */

async function* events(res) {
  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) yield JSON.parse(line);
  }
}

let lap = null; // { id, started }: the readout that is counting up

function startLap(id) {
  lap = { id, started: performance.now() };
}

// Runs work with a cancel handle and a running clock.
async function busy(work) {
  job = new AbortController();
  const { signal } = job;
  const clock = setInterval(() => { if (lap) $(`${lap.id}-ms`).textContent = ms(performance.now() - lap.started); }, 50);
  setKeys();
  try {
    await work(signal);
  } catch (error) {
    fail(signal.aborted ? "Cancelled. Your text is kept under Type." : error.message);
  } finally {
    clearInterval(clock);
    lap = null;
    job = null;
    setKeys();
    renderHistory();
  }
}

async function post(path, options) {
  let res;
  try {
    res = await fetch(path, { method: "POST", ...options });
  } catch (error) {
    if (options.signal.aborted) throw error;
    throw new Error("The local server did not answer. Check that it is running.");
  }
  if (!res.ok) throw new Error((await res.json()).error);
  return res;
}

async function parse(text, signal, stt = null, stress = null) {
  showStt(stt);
  startLap("llm");
  $("input").value = text; // kept until a result is saved, so nothing said is lost
  const res = await post("/api/parse", {
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input: text, model: selected }),
  });
  let capture;
  let result;
  for await (const event of events(res)) {
    if (event.type === "loading") {
      show("busy", text, `${event.model} is still loading. The next one will be quick.`);
    } else if (event.type === "start") {
      capture = { id: crypto.randomUUID(), at: Date.now(), text, stt, lookups: [], tasks: [], deadlines: [], drafts: [] };
      openDeck(capture);
      show("busy", text, event.model);
      stress?.then((words) => setStress(capture, words));
    } else {
      merge(capture, event.data);
      if (event.type === "result") result = event;
    }
  }
  if (!result) throw new Error("The connection dropped. Your text is kept under Type.");
  if (!result.ok) throw new Error("No local model answered. Your text is kept under Type.");

  Object.assign(capture, { model: result.model, ms: result.ms, firstMs: result.firstMs });
  if (!count(capture)) throw new Error("Nothing to act on in that. Try naming something to do, look up or send.");
  capture.saved = true;
  const stored = save(capture);
  $("input").value = "";
  // Let the clock stop before showing the measured time.
  setTimeout(() => {
    if (current !== capture || job) return;
    describe(capture);
    if (result.truncated) $("detail").textContent = "Too long to finish. Some items may be missing.";
    if (!stored) $("detail").textContent = "This browser would not save it.";
  });
}

/* Voice */

let hold = null; // { released, session, timer, free } while the key is down, or until the
// shortcut is pressed again if free

// Loads the models if they are not in memory.
const warm = () => fetch("/api/warm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: selected }) }).catch(() => {});

async function press(free = false) {
  if (rewind && !job) return catchThat();
  if (hold || job || !speech) return;
  const mine = hold = { released: false, free };
  show("arming", "Opening the microphone…");
  if (speech !== "browser") warm();
  try {
    if (speech === "browser") mine.listener = await recognize();
    mine.session = await record((value) => { if (hold === mine) voice.level(value); });
  } catch {
    hold = null;
    mine.listener?.stop().catch(() => {});
    return fail("No microphone access. Allow it in the browser, or use Type.");
  }
  $("rate").textContent = `INPUT: ${(mine.session.sampleRate / 1000).toFixed(1)} KHZ`;
  if (mine.released) {
    await mine.session.stop().catch(() => {});
    await mine.listener?.stop().catch(() => {});
    hold = null;
    return show("idle", "Microphone is ready. Hold the button while you speak.");
  }
  show("listening", free ? "Listening. Press the shortcut again, or click the button, to parse." : "Listening. Release to parse.");
  mine.timer = setTimeout(release, MAX_SECONDS * 1000);
  const started = performance.now();
  mine.clock = setInterval(() => { $("talk-label").textContent = ((performance.now() - started) / 1000).toFixed(1); }, 100);
}

async function release() {
  if (!hold || hold.released) return;
  const mine = hold;
  mine.released = true;
  if (!mine.session) return; // press() cleans up once the microphone opens
  clearTimeout(mine.timer);
  clearInterval(mine.clock);
  await busy(async (signal) => {
    show("busy", "Transcribing…");
    $("stt").hidden = false;
    $("llm").hidden = true;
    startLap("stt");
    let clip;
    try {
      await new Promise((resolve) => setTimeout(resolve, TAIL_MS));
      clip = await mine.session.stop();
    } catch {
      throw new Error("That was too short. Hold the button while you speak.");
    } finally {
      hold = null;
    }
    const started = performance.now();
    const heard = mine.listener
      ? { text: await mine.listener.stop(), engine: "browser", ms: performance.now() - started }
      : await (await post("/api/transcribe", { signal, headers: { "content-type": clip.type || "audio/webm" }, body: clip })).json();
    await understand(heard, clip, signal);
  });
}

async function understand({ text, ...stt }, clip, signal) {
  if (!text) throw new Error("No speech recognised. Try again, or use Type.");
  const stress = stt.engine === "whisper"
    ? post("/api/stress", { signal, headers: { "content-type": clip.type || "audio/webm", "x-transcript": encodeURIComponent(text) }, body: clip }).then((res) => res.json()).then(({ words }) => words).catch(() => null)
    : null;
  await parse(text, signal, stt, stress);
}

/* Rewind: press after you said it */

function stopRewind() {
  rewind?.stop();
  rewind = null;
}

async function toggleRewind() {
  if (hold || job) return;
  if (rewind) {
    stopRewind();
    show("idle", "Rewind is off. Nothing was kept.");
    return setKeys();
  }
  show("arming", "Opening the microphone…");
  try {
    rewind = await remember((value) => voice.level(value));
  } catch {
    return fail("No microphone access. Allow it in the browser, or use Type.");
  }
  $("rate").textContent = `INPUT: ${(rewind.sampleRate / 1000).toFixed(1)} KHZ`;
  show("rewind", "Rewind is on. Talk, then tap Catch that.", "The last 30 seconds stay in this tab until you tap. Tell people around you that it is on.");
  setKeys();
  waitForShortcut(); // now this tab is the one that has something to catch
}

async function catchThat() {
  const mine = rewind;
  rewind = null;
  await busy(async (signal) => {
    show("busy", "Going back 30 seconds…");
    $("stt").hidden = false;
    $("llm").hidden = true;
    startLap("stt");
    const clip = await mine.take();
    await understand(await (await post("/api/transcribe", { signal, headers: { "content-type": clip.type }, body: clip })).json(), clip, signal);
  });
}

/* Controls */

function setMode(typing) {
  if (rewind) { stopRewind(); show("idle", ""); }
  $("form").dataset.off = typing ? "" : "yes";
  setKeys();
  $("mode").textContent = typing ? "Speak" : "Type";
  if (typing) $("input").focus();
}

const submit = (text) => { if (text.trim() && !job && !hold) busy((signal) => parse(text.trim(), signal)); };

$("talk").addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  $("talk").setPointerCapture(event.pointerId);
  press();
});
for (const type of ["pointerup", "pointercancel"]) $("talk").addEventListener(type, release);
$("talk").addEventListener("contextmenu", (event) => event.preventDefault());

const isTalkKey = (event) => event.code === "Space" && !$("talk").hidden
  && (event.target === document.body || event.target === $("talk"));
addEventListener("keydown", (event) => {
  if (!isTalkKey(event)) return;
  event.preventDefault();
  if (!event.repeat) press();
});
addEventListener("keyup", (event) => { if (event.code === "Space" && hold) { event.preventDefault(); release(); } });
addEventListener("blur", () => { if (!hold?.free) release(); });

$("mode").addEventListener("click", () => { if (!hold) setMode(Boolean($("form").dataset.off)); });
$("rewind").addEventListener("click", toggleRewind);
$("form").addEventListener("submit", (event) => { event.preventDefault(); submit($("input").value); });
$("input").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); submit($("input").value); }
});
function startOver() {
  current = null;
  view("capture");
  show("idle", "");
}
$("next").addEventListener("click", () => (job ? job.abort() : startOver()));
$("presets").append(...Object.entries(PRESETS).map(([name, text]) => {
  const button = el("button", { type: "button", textContent: name, ariaLabel: `${name} sample` });
  button.addEventListener("click", () => submit(text));
  return button;
}));

/* The global shortcut, from scripts/macos-hotkey.swift */

const SHORTCUTS = {
  listen: () => (hold ? release() : press(true)),
  rewind: () => (hold ? undefined : rewind ? catchThat() : toggleRewind()),
};

async function onShortcut(action) {
  if (!Object.hasOwn(SHORTCUTS, action) || job) return;
  if (!speech || speech === "browser" && action === "rewind") return fail("This needs Whisper or Gemma to transcribe. Use Type instead.");
  if (action === "listen" && rewind) stopRewind();
  if (!hold && unit.dataset.view === "deck") startOver();
  if (!hold && !$("form").dataset.off) setMode(false);
  await SHORTCUTS[action]();
}

let shortcuts = null;
function waitForShortcut() {
  shortcuts?.close();
  shortcuts = new EventSource("/api/shortcut");
  shortcuts.onmessage = ({ data }) => onShortcut(data);
}

// The same from a link, when no tab was open: /?action=listen or /?action=rewind. It is
// taken off the address, so that reloading does not do it again.
function followLink() {
  const action = new URLSearchParams(location.search).get("action");
  if (!action) return;
  history.replaceState(null, "", "/");
  onShortcut(action);
}

/* Health */

const PILL = { warming_up: "Loading model", ready: "Ready" };

async function checkHealth() {
  let health = { ollama: false, models: [], speech: null };
  let link = "SERVER OFFLINE";
  try {
    health = await (await fetch("/api/health", { signal: AbortSignal.timeout(3000) })).json();
    link = health.ollama ? "OFFLINE READY" : "OLLAMA NOT RUNNING";
  } catch { /* keep the defaults */ }

  const ready = health.models.filter((m) => m.installed).map((m) => m.name);
  if (health.ollama && !ready.length) link = "NO MODEL INSTALLED";
  if (ready.length && !ready.includes(selected)) selected = ready.includes(health.activeModel) ? health.activeModel : ready[0];
  onMac = Boolean(health.actions);
  loadingModel = health.status === "warming_up";
  $("ready").dataset.status = health.status ?? "error";
  const pill = PILL[health.status] ?? { "OLLAMA NOT RUNNING": "Ollama is off", "NO MODEL INSTALLED": "No model", "SERVER OFFLINE": "Offline" }[link] ?? "Model error";
  if ($("ready").textContent !== pill) $("ready").firstChild.textContent = pill;
  $("ready").title = health.activeModel ?? "";
  $("ram").hidden = !health.ramWarning;
  $("ram").textContent = health.ramWarning ?? "";
  if (link === "OFFLINE READY" && health.status !== "ready") link = loadingModel ? "LOADING MODEL" : "MODEL DID NOT LOAD";
  speech = health.speech ?? (canRecognize && health.models.length ? "browser" : null);
  // Not offline if the browser may send speech away.
  if (/^(OFFLINE READY|LOADING MODEL)$/.test(link) && speech === "browser") link = "SPEECH USES THE BROWSER";
  $("engine").textContent = `STT: ${(speech ?? "--").toUpperCase()}`;
  $("link").textContent = link;
  $("link").dataset.ok = /^(OFFLINE READY|LOADING MODEL)$/.test(link);
  $("model").textContent = `MODEL: ${(selected ?? "--").toUpperCase()}`;

  $("talk").disabled = !speech;
  setTalkLabel();
  setKeys();

  const shown = JSON.stringify([health.models, selected]);
  if (health.models.length && $("models").dataset.shown !== shown) {
    const focused = [...$("models").children].indexOf(document.activeElement);
    $("models").dataset.shown = shown;
    $("models").replaceChildren(...health.models.map(({ name, installed }) => {
      const button = el("button", {
        type: "button", textContent: name, disabled: !installed,
        title: installed ? "" : `Not installed. Run: ollama pull ${name}`,
        ariaPressed: String(name === selected),
      });
      button.addEventListener("click", () => { selected = name; warm(); checkHealth(); });
      return button;
    }));
    $("models").children[focused]?.focus();
  }
}

setMode(false);
renderHistory();
checkHealth().then(() => {
  waitForShortcut();
  followLink();
  addEventListener("focus", followLink);
});
let tick = 0;
setInterval(() => {
  tick++;
  if (!job && !hold && (loadingModel || tick % 5 === 0)) checkHealth();
}, 1000);
