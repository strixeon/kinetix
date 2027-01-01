// Turns what was expected and what Kinetix heard into numbers. No models in here.
export const bare = (word) => word.toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const wordsOf = (text) => text.split(/\s+/).map(bare).filter(Boolean);
const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/gi, "l").replace(/ø/gi, "o").replace(/ß/g, "ss").toLowerCase();
const has = (text, name) => new RegExp(`(?<![\\p{L}\\p{N}])${plain(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(plain(text));

// How many words have to change to turn one text into the other.
export function wordErrors(expected, heard) {
  const [a, b] = [wordsOf(expected), wordsOf(heard)];
  let row = b.map((_, j) => j + 1);
  row.unshift(0);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return { errors: row[b.length], words: a.length };
}

// stressed: the words that were flagged, or null if stress could not be measured.
export function scoreClip(clip, { text, stressed, data, times }) {
  const wanted = clip.stressed.map(bare).map(plain);
  const flagged = (stressed ?? []).map(bare).map(plain);
  const left = [...flagged];
  const hits = wanted.filter((word) => {
    const at = left.indexOf(word);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  }).length;
  const dates = [...data.deadlines, ...data.lookups].map((item) => item.iso_hint).filter(Boolean);
  const cards = JSON.stringify(data);
  return {
    file: clip.file, expected: clip.text, heard: text, times,
    ...wordErrors(clip.text, text),
    stress: { expected: clip.stressed, flagged: stressed, hits, extra: left.length, missed: wanted.length - hits },
    cities: clip.city.map((name) => ({ name, heard: has(text, name), onCard: has(cards, name) })),
    date: clip.date ? { expected: clip.date, found: dates, right: dates.includes(clip.date) } : null,
  };
}

const rate = (right, of) => ({ right, of, rate: of ? Number((right / of).toFixed(3)) : null });

function spread(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const at = (share) => sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? null;
  return { median: at(0.5), p90: at(0.9), max: sorted.at(-1) ?? null };
}

export function summarize(results) {
  const done = results.filter((r) => !r.error);
  const sum = (pick) => done.reduce((total, r) => total + pick(r), 0);
  const hits = sum((r) => r.stress.hits);
  const flat = done.filter((r) => !r.stress.expected.length);
  const cities = done.flatMap((r) => r.cities);
  const dates = done.filter((r) => r.date);
  const words = sum((r) => r.words);
  return {
    clips: results.length,
    failed: results.length - done.length,
    stress: {
      precision: rate(hits, hits + sum((r) => r.stress.extra)),
      recall: rate(hits, hits + sum((r) => r.stress.missed)),
      flatClipsWithFalseStress: rate(flat.filter((r) => r.stress.extra).length, flat.length),
      notMeasured: done.filter((r) => r.stress.flagged === null).length,
    },
    cities: { heard: rate(cities.filter((c) => c.heard).length, cities.length), onCard: rate(cities.filter((c) => c.onCard).length, cities.length) },
    dates: rate(dates.filter((r) => r.date.right).length, dates.length),
    words: rate(Math.max(0, words - sum((r) => r.errors)), words),
    ms: Object.fromEntries(["whisper", "ollama", "validation", "total"].map((key) => [key, spread(done.map((r) => r.times[key]))])),
  };
}

const share = ({ right, of, rate: value }) => (of ? `${(value * 100).toFixed(1)}% (${right} of ${of})` : "not tested");
const cell = (value) => String(value).replace(/\|/g, "\\|").replace(/\s+/g, " ");
const list = (items) => (items === null ? "not measured" : items.join(", ") || "none");

export function toMarkdown({ at, voice, models, whisper, memory, summary: s, results }) {
  return `# Kinetix voice test

${at.slice(0, 10)}. Voice: ${cell(voice)}. ${s.clips} clips${s.failed ? `, ${s.failed} failed and left out of the scores` : ""}. Whisper: ${cell(whisper)}. Gemma: ${cell(models.join(", ") || "none")}.

| Measure | Result |
| :-- | :-- |
| Stress precision: flagged words that were stressed | ${share(s.stress.precision)} |
| Stress recall: stressed words that were flagged | ${share(s.stress.recall)} |
| Flat clips with a false stress | ${share(s.stress.flatClipsWithFalseStress)} |
| Cities right in the transcript | ${share(s.cities.heard)} |
| Cities right on a card | ${share(s.cities.onCard)} |
| Dates right | ${share(s.dates)} |
| Words right | ${share(s.words)} |

| Time in ms | Median | 90th percentile | Slowest |
| :-- | --: | --: | --: |
${Object.entries({ whisper: "Whisper, with audio conversion", ollama: "Ollama", validation: "JavaScript checks", total: "Total" }).map(([key, name]) => `| ${name} | ${s.ms[key].median ?? "-"} | ${s.ms[key].p90 ?? "-"} | ${s.ms[key].max ?? "-"} |`).join("\n")}

With the model loaded, ${memory?.freeGb ?? "an unknown number of"} of ${memory?.totalGb ?? "?"} GB of memory was free. Times are much longer when there is little, so close other apps before measuring them.

Stress is measured while Gemma works and does not delay the cards, so it is not in the total.${s.stress.notMeasured ? ` It could not be measured in ${s.stress.notMeasured} clips, which count as nothing flagged.` : ""}

| Clip | Heard | Stressed | Flagged | Cities | Date |
| :-- | :-- | :-- | :-- | :-- | :-- |
${results.map((r) => (r.error
    ? `| ${cell(r.file)} | Failed: ${cell(r.error)} | | | | |`
    : `| ${cell(r.file)} | ${cell(r.heard)} | ${cell(list(r.stress.expected))} | ${cell(list(r.stress.flagged))} | ${cell(r.cities.map((c) => `${c.name} ${c.heard ? "yes" : "no"}`).join(", ") || "-")} | ${r.date ? (r.date.right ? "yes" : `no: ${cell(r.date.found.join(", ") || "none")}`) : "-"} |`)).join("\n")}
`;
}
