import test from "node:test";
import assert from "node:assert/strict";
import { scoreClip, summarize, toMarkdown, wordErrors } from "../evals/score.js";

const times = { whisper: 300, ollama: 2000, validation: 4, total: 2304 };
const data = (place, iso_hint) => ({ lookups: [], tasks: [{ title: `Fly to ${place}`, priority: "high", due: "" }], deadlines: [{ event: "Fly", when: "Friday", iso_hint }], drafts: [] });
const clip = { file: "a.wav", text: "Fly to Łódź on Friday", stressed: ["Łódź"], city: ["Łódź"], date: "2027-01-08" };

test("counts wrong, missing and added words", () => {
  assert.deepEqual(wordErrors("Send Marco the deck.", "send marco the deck"), { errors: 0, words: 4 });
  assert.deepEqual(wordErrors("send the deck now", "send a deck"), { errors: 2, words: 4 });
  assert.deepEqual(wordErrors("send", ""), { errors: 1, words: 1 });
});

test("precision, recall and the flat baseline", () => {
  const right = scoreClip(clip, { text: "Fly to Lodz on Friday", stressed: ["Lodz"], data: data("Lodz", "2027-01-08"), times });
  assert.deepEqual([right.cities[0].heard, right.cities[0].onCard, right.date.right], [true, true, true]);
  const hit = scoreClip(clip, { text: clip.text, stressed: ["Łódź", "Friday"], data: data("Łódź", "2027-01-08"), times });
  const miss = scoreClip(clip, { text: "Fly to woods on Friday", stressed: null, data: data("woods", "2027-01-15"), times });
  const flat = scoreClip({ ...clip, stressed: [] }, { text: clip.text, stressed: ["fly"], data: data("Łódź", null), times });
  const { stress, cities, dates, failed, ms } = summarize([hit, miss, flat, { file: "b.wav", error: "silent" }]);
  assert.deepEqual(stress.precision, { right: 1, of: 3, rate: 0.333 });
  assert.deepEqual(stress.recall, { right: 1, of: 2, rate: 0.5 });
  assert.deepEqual(stress.flatClipsWithFalseStress, { right: 1, of: 1, rate: 1 });
  assert.deepEqual([stress.notMeasured, cities.heard.right, dates.right, failed, ms.total.median], [1, 2, 1, 1, 2304]);
});

test("a city inside another word does not count", () => {
  assert.equal(scoreClip({ ...clip, city: ["Nice"] }, { text: "a nicer day", stressed: [], data: data("x", null), times }).cities[0].heard, false);
});

test("nothing tested is not a score of zero or 100%", () => {
  const summary = summarize([]);
  assert.equal(summary.stress.recall.rate, null);
  assert.match(toMarkdown({ at: "2027-01-04T00:00:00Z", voice: "human", models: [], whisper: "x", summary, results: [] }), /not tested/);
});
