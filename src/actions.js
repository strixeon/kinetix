// Puts a card into a Mac app, and only runs when its button is clicked. What was said is
// passed to AppleScript as arguments, never as part of the script.
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTime, toIcs } from "../public/ics.js";
import { realDate } from "./dates.js";
import { validate } from "./validate.js";

const TIMEOUT_MS = 60_000; // the first time, macOS asks for permission and waits
const KEEP_FILE_MS = 60_000;

const text = (maxLength, minLength = 0) => ({ type: "string", minLength, maxLength });
const date = { type: ["string", "null"], maxLength: 10 };
const shape = (action, properties) => ({
  type: "object",
  properties: { action: { type: "string", enum: [action] }, ...properties },
  required: ["action", ...Object.keys(properties)],
});
const SCHEMAS = {
  reminder: shape("reminder", { title: text(300, 1), priority: { type: "string", enum: ["high", "normal"] }, date, when: text(200) }),
  event: shape("event", { title: text(300, 1), date: text(10, 10), when: text(200) }),
  draft: shape("draft", { channel: { type: "string", enum: ["email", "message"] }, recipient: text(200), body: text(4000, 1) }),
};

// A message if the request is not exactly what an action needs, otherwise null.
export function checkAction(body) {
  const schema = Object.hasOwn(SCHEMAS, body?.action ?? "") ? SCHEMAS[body.action] : null;
  if (!schema) return "Unknown action.";
  const problem = validate(schema, body);
  if (problem) return `Invalid action: ${problem}.`;
  const extra = Object.keys(body).find((key) => !Object.hasOwn(schema.properties, key));
  if (extra) return `Invalid action: unexpected ${extra.slice(0, 40)}.`;
  if (body.date && !realDate(body.date)) return "Invalid action: not a real date.";
  return null;
}

// The day is set to 1 first: setting February while it is the 31st gives March.
const REMINDER = `
on run {theTitle, highPriority, y, m, d, theSeconds}
  tell application "Reminders"
    set theItem to make new reminder at end of default list with properties {name:theTitle}
    if highPriority is "yes" then set priority of theItem to 1
    if y is not "" then
      if theSeconds is "" then
        set allday due date of theItem to my moment(y, m, d, 0)
      else
        set due date of theItem to my moment(y, m, d, theSeconds)
      end if
    end if
  end tell
end run
on moment(y, m, d, theSeconds)
  set theDate to current date
  set day of theDate to 1
  set year of theDate to y as integer
  set month of theDate to m as integer
  set day of theDate to d as integer
  set time of theDate to theSeconds as integer
  return theDate
end moment`;

function run(program, args, input = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ["pipe", "ignore", "pipe"], signal: AbortSignal.timeout(TIMEOUT_MS) });
    let problem = "";
    child.stderr.on("data", (chunk) => { problem += chunk; });
    child.stdin.on("error", () => {}); // it quit early; the exit code says why
    child.on("error", (error) => reject(error.name === "AbortError" ? new Error("The app did not answer. Look for a permission question from macOS, then try again.") : error));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(problem))));
    child.stdin.end(input);
  });
}

async function addReminder(config, { title, priority, date: iso, when }) {
  const time = iso ? parseTime(when) : null;
  const day = iso ? iso.split("-").map(Number) : ["", "", ""];
  try {
    await run(config.osascript, ["-", title, priority === "high" ? "yes" : "no", ...day.map(String), time ? String(time.h * 3600 + time.m * 60) : ""], REMINDER);
  } catch (error) {
    if (/-1743\b/.test(error.message)) throw new Error("macOS blocked it. Allow Reminders for the app that runs Kinetix, under System Settings, Privacy & Security, Automation.");
    if (/^The app did not answer/.test(error.message)) throw error;
    console.error(error.message);
    throw new Error("Reminders did not accept it.");
  }
}

// Calendar shows the event and asks which calendar it belongs in. The file is only needed
// until Calendar has read it.
async function addEvent(config, { title, date: iso, when }) {
  const folder = await mkdtemp(join(tmpdir(), "kinetix-"));
  const remove = () => rm(folder, { recursive: true, force: true }).catch(() => {});
  try {
    const file = join(folder, "event.ics");
    await writeFile(file, toIcs({ event: title, when, iso_hint: iso }), { mode: 0o600 });
    await run(config.open, ["-b", "com.apple.iCal", file]);
  } catch (error) {
    await remove();
    console.error(error.message);
    throw new Error("Calendar did not open.");
  }
  setTimeout(remove, KEEP_FILE_MS).unref();
}

const EMAIL = /^[^\s@,;:?&<>"]+@[^\s@,;:?&<>"]+\.[^\s@,;:?&<>"]+$/;
const PHONE = /^\+?[\d ().-]{5,20}$/;

// Kinetix hears a name, not an address. Without one the draft opens with nobody filled in.
export function draftUrl({ channel, recipient, body }) {
  const to = recipient.trim();
  const words = encodeURIComponent(body.replace(/\r?\n/g, "\r\n"));
  if (channel === "email") return `mailto:${EMAIL.test(to) ? encodeURIComponent(to).replace("%40", "@") : ""}?body=${words}`;
  const address = PHONE.test(to) ? to.replace(/[^\d+]/g, "") : EMAIL.test(to) ? encodeURIComponent(to).replace("%40", "@") : "";
  return `sms:${address}&body=${words}`;
}

async function openDraft(config, draft) {
  try {
    await run(config.open, [draftUrl(draft)]);
  } catch (error) {
    console.error(error.message);
    throw new Error(`${draft.channel === "email" ? "Your mail app" : "Messages"} did not open.`);
  }
}

const ACTIONS = { reminder: addReminder, event: addEvent, draft: openDraft };
export const act = (config, body) => ACTIONS[body.action](config, body);
