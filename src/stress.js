// Which words were stressed. Whisper says when each word was spoken, and the recording
// says how loud, high and long it was. A word stands out only against the rest of
// the same sentence, so a loud voice or a close microphone changes nothing.
const RATE = 16_000;
const HOP = RATE / 100; // a reading every 10 ms
const WINDOW = HOP * 3;
const PLAIN = new Set("a an the i i'm i'll i've i'd you your me my we our it its it's he she his her they them their this that and or but so if as of to in on at by for from with about is are was be am do does did have has had will can could should would need just also okay ok um uh please up out then than".split(" "));

const bareWord = (word) => word.toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const middle = (list) => { const sorted = [...list].sort((a, b) => a - b); return sorted.length ? (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2 : 0; };

// Loudness in dB of each 30 ms window.
function loudness(pcm) {
  const total = Math.floor(pcm.length / 2);
  const out = [];
  for (let at = 0; at + WINDOW <= total; at += HOP) {
    let sum = 0;
    for (let i = at; i < at + WINDOW; i++) sum += (pcm.readInt16LE(i * 2) / 32768) ** 2;
    out.push(10 * Math.log10(sum / WINDOW + 1e-9));
  }
  return out;
}

// The part with speech in it. Silence at either end throws Whisper's timings off.
export function trim(pcm) {
  const db = loudness(pcm);
  const sorted = [...db].sort((a, b) => a - b);
  const limit = Math.max(sorted[Math.floor(sorted.length * 0.99)] - 30, sorted[Math.floor(sorted.length * 0.05)] + 6);
  const loud = (i) => db[i] > limit && db[i + 1] > limit && db[i + 2] > limit;
  let from = 0;
  let to = db.length - 1;
  while (from < to && !loud(from)) from++;
  while (to > from && !loud(to - 2)) to--;
  return pcm.subarray(Math.max(0, from - 6) * HOP * 2, (to + 12) * HOP * 2);
}

// Pitch in semitones at one moment, or null where there is none, as in "s".
function pitchAt(pcm, at) {
  const size = 640;
  const start = Math.round(at) - size / 2;
  if (start < 0 || (start + size + 230) * 2 > pcm.length) return null;
  const x = new Float32Array(size + 230);
  for (let i = 0; i < x.length; i++) x[i] = pcm.readInt16LE((start + i) * 2);
  let best = 0;
  let lag = 0;
  for (let k = 40; k < 228; k += 1) { // 400 to 70 Hz
    let xy = 0; let xx = 1; let yy = 1;
    for (let i = 0; i < size; i += 2) { xy += x[i] * x[i + k]; xx += x[i] ** 2; yy += x[i + k] ** 2; }
    const r = xy / Math.sqrt(xx * yy);
    if (r > best + 0.03) { best = r; lag = k; } // the margin keeps it off the octave below
  }
  return best > 0.6 ? 12 * Math.log2(RATE / lag / 55) : null;
}

function features(pcm, words) {
  const db = loudness(pcm);
  return words.map((word) => {
    const from = Math.max(0, Math.round(word.start / 10));
    const frames = db.slice(from, Math.max(from + 4, Math.round(word.end / 10) - 1)).map((value, i) => [value, from + i]).sort((a, b) => b[0] - a[0]);
    const top = frames.slice(0, Math.max(3, Math.round(frames.length * 0.3)));
    const pitch = top.slice(0, 7).map(([, i]) => pitchAt(pcm, i * HOP + WINDOW / 2)).filter((p) => p !== null);
    return { peak: middle(top.map(([, i]) => i * 10 + 15)), loud: middle(top.map(([value]) => value)), pitch: pitch.length ? middle(pitch) : null, pace: (word.end - word.start) / (bareWord(word.text).length + 2) };
  });
}
const isPlain = (word) => { const bare = bareWord(word); return !bare || PLAIN.has(bare); };

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// Each word's score is roughly how many dB it stands out by. Pitch and length only
// help a word that is already louder: names and last words are long and high anyway.
function scoreWords(words, found) {
  const content = words.map((word, i) => i).filter((i) => !isPlain(words[i].text));
  return words.map((word, i) => {
    const others = content.filter((j) => j !== i);
    if (others.length < 3) return 0;
    const loud = found[i].loud - middle(others.map((j) => found[j].loud));
    const pitches = others.map((j) => found[j].pitch).filter((p) => p !== null);
    const high = found[i].pitch === null || pitches.length < 3 ? 0 : clamp(found[i].pitch - middle(pitches), -2, 6);
    const long = clamp(Math.log2(found[i].pace / middle(others.map((j) => found[j].pace))), -1, 1);
    return loud + (loud > 1 ? high * 0.4 + long * 0.8 : 0);
  });
}

const STRESSED = 4;

// The stressed words, given each word's score. Whisper's timings can be a syllable
// off, so a stress that lands on "the" or "about" belongs to the word beside it.
function findStressed(words, scores, found) {
  const stressed = words.map(() => false);
  const plain = words.map((word) => isPlain(word.text));
  for (let i = 0; i < words.length; i++) {
    if (scores[i] < STRESSED) continue;
    let end = i;
    while (end + 1 < words.length && scores[end + 1] >= STRESSED) end++;
    const group = words.map((_, j) => j).slice(i, end + 1);
    const top = Math.max(...group.map((j) => scores[j]));
    const own = group.filter((j) => !plain[j]);
    if (own.length) own.filter((j) => scores[j] >= Math.max(...own.map((k) => scores[k])) - 3).forEach((j) => { stressed[j] = true; });
    if (!own.length && top >= STRESSED + 1) {
      const peak = found[group.find((j) => scores[j] === top)].peak;
      const near = [i - 1, end + 1].filter((j) => words[j] && !plain[j]).map((j) => [Math.min(Math.abs(words[j].start - peak), Math.abs(words[j].end - peak)), j]).sort((a, b) => a[0] - b[0])[0];
      if (near) stressed[near[1]] = true;
    }
    i = end;
  }
  // Stressing everything is just talking loudly.
  const content = plain.filter((value) => !value).length;
  return stressed.filter(Boolean).length > Math.max(2, content / 3) ? stressed.map(() => false) : stressed;
}

// Gives every word of the final text its time in the recording. Whisper's timed pass can
// differ from it, because city names are corrected: what doesn't match takes the time of
// the words in the same place.
export function align(text, timed) {
  const words = text.split(/\s+/).filter(Boolean).map((word) => ({ text: word, start: null, end: null }));
  const a = words.map((word) => bareWord(word.text));
  const b = timed.map((word) => bareWord(word.text));
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  }
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      Object.assign(words[i++], { start: timed[j].start, end: timed[j++].end });
      continue;
    }
    const [fromI, fromJ] = [i, j];
    while (i < a.length && j < b.length && a[i] !== b[j]) same[i + 1][j] >= same[i][j + 1] ? i++ : j++;
    if (i >= a.length || j >= b.length) [i, j] = [a.length, b.length];
    const [gapA, gapB] = [words.slice(fromI, i), timed.slice(fromJ, j)];
    if (gapB.length) gapA.forEach((word, k) => {
      const first = Math.floor((k * gapB.length) / gapA.length);
      const last = Math.max(first, Math.ceil(((k + 1) * gapB.length) / gapA.length) - 1);
      Object.assign(word, { start: gapB[first].start, end: gapB[last].end });
    });
  }
  return words;
}

// [[weight, stressed], ...] for each word of the text, or null if the timings don't fit it.
// Weight runs from 0 to 1, and about 0.45 is usual.
export function weigh(pcm, text, timed) {
  const words = align(text, timed);
  const known = words.filter((word) => word.start !== null);
  if (known.length < 4 || known.length < words.length * 0.8) return null;
  const found = features(pcm, known);
  const scores = scoreWords(known, found);
  const stressed = findStressed(known, scores, found);
  return words.map((word) => {
    const i = known.indexOf(word);
    if (i < 0) return [0.45, false];
    const weight = stressed[i] ? Math.max(0.85, 0.45 + scores[i] * 0.07) : Math.min(0.65, 0.45 + scores[i] * 0.05);
    return [Number(clamp(weight, 0.1, 1).toFixed(2)), stressed[i]];
  });
}
