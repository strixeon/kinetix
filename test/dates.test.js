import test from "node:test";
import assert from "node:assert/strict";
import { resolveDate } from "../src/dates.js";
import { parseTime, toIcs } from "../public/ics.js";

const now = new Date(2026, 11, 29, 23, 30); // Tuesday, late evening

for (const [when, hint, expected] of [
  ["by Friday", "2027-01-08", "2027-01-01"],
  ["Tuesday", null, "2027-01-05"],
  ["next Monday", null, "2027-01-04"],
  ["next Friday", null, "2027-01-08"],
  ["tonight", null, "2026-12-29"],
  ["tomorrow at 9", null, "2026-12-30"],
  ["the day after tomorrow", null, "2026-12-31"],
  ["in two weeks", null, "2027-01-12"],
  ["January 12th at 9:30am", null, "2027-01-12"],
  ["the 3rd of March", null, "2027-03-03"],
  ["February 30", null, null],
  ["end of the quarter", "2027-03-31", "2027-03-31"],
  ["soon", "2024-01-01", null],
  ["soon", "2027-02-31", null],
  ["Monday, maybe", null, "2027-01-04"],
]) {
  test(`date: ${when}`, () => assert.equal(resolveDate(when, hint, now), expected));
}

test("times", () => {
  assert.deepEqual(parseTime("Friday at 3pm"), { h: 15, m: 0 });
  assert.deepEqual(parseTime("12:15 a.m."), { h: 0, m: 15 });
  assert.deepEqual(parseTime("at 17:45"), { h: 17, m: 45 });
  assert.equal(parseTime("January 12"), null);
});

test("calendar files", () => {
  const allDay = toIcs({ event: "Ship; test, now", when: "Thursday", iso_hint: "2026-12-31" }, now, "u");
  assert.match(allDay, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n/);
  assert.match(allDay, /SUMMARY:Ship\\; test\\, now\r\n/);
  const timed = toIcs({ event: "é".repeat(80), when: "11:30pm", iso_hint: "2026-12-31" }, now, "u");
  assert.match(timed, /DTSTART:20261231T233000\r\nDTEND:20270101T003000\r\n/);
  for (const line of timed.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
});
