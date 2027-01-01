import test from "node:test";
import assert from "node:assert/strict";
import { align, trim, weigh } from "../src/stress.js";
import { leanedOn, leans } from "../public/stress.js";

const RATE = 16_000;
const TEXT = "Send Marco the slides, book the flight to Berlin, and call Anna tomorrow.";
const said = TEXT.split(" ");
const timed = said.map((text, i) => ({ text, start: i * 300, end: i * 300 + 300 }));

// 300 ms of tone per word with a short gap; the loud one is 10 dB up.
function speech(loud) {
  const pcm = Buffer.alloc(said.length * RATE * 0.3 * 2);
  for (let i = 0; i < pcm.length / 2; i++) {
    const word = Math.floor(i / (RATE * 0.3));
    const inside = (i % (RATE * 0.3)) / RATE < 0.24;
    pcm.writeInt16LE(inside ? Math.round((said[word] === loud ? 9500 : 3000) * Math.sin((i / RATE) * 2 * Math.PI * 150)) : 0, i * 2);
  }
  return pcm;
}
const stressed = (words) => said.filter((_, i) => words[i][1]);

test("the word that was leaned on stands out", () => {
  assert.deepEqual(stressed(weigh(speech("Berlin,"), TEXT, timed)), ["Berlin,"]);
  assert.deepEqual(stressed(weigh(speech("Marco"), TEXT, timed)), ["Marco"]);
});

test("an even reading has no stress", () => {
  assert.deepEqual(stressed(weigh(speech(null), TEXT, timed)), []);
});

test("no timings means no answer", () => {
  assert.equal(weigh(speech(null), TEXT, []), null);
});

test("corrected words take the time of what was first heard", () => {
  const words = align("Fly to Łódź tomorrow", [["Fly", 0], ["to", 1], ["woods", 2], ["tomorrow", 3]].map(([text, i]) => ({ text, start: i * 100, end: i * 100 + 100 })));
  assert.deepEqual(words.map((word) => word.start), [0, 100, 200, 300]);
});

test("silence around the speech is dropped", () => {
  const quiet = Buffer.alloc(RATE * 2);
  const all = speech(null);
  const cut = trim(Buffer.concat([quiet, all, quiet]));
  assert.ok(cut.length < all.length + RATE * 0.6 && cut.length > all.length * 0.9, `${cut.length} of ${all.length}`);
});

test("stress reaches only the card it was said for", () => {
  const leaning = leans(TEXT, said.map((word) => [0.45, word === "Berlin,"]));
  assert.equal(leanedOn({ title: "Book the flight to Berlin" }, leaning), "Berlin");
  assert.equal(leanedOn({ title: "Send Marco the slides" }, leaning), null);
  assert.deepEqual(leans(TEXT, null), []);
});
