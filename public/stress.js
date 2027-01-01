// What you leaned on matters more. Each item takes the stress of the words it came from.
const bare = (word) => word.toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const split = (text) => text.split(/\s+/).filter(Boolean);
const FIELDS = ["title", "event", "recipient", "body", "topic", "from", "place"];
const wordsIn = (item) => new Set(FIELDS.flatMap((field) => split(item[field] ?? "")).map(bare));

// The stressed words in a text: [{ word, near }], near being the words around each one.
export function leans(text, words) {
  const said = split(text);
  if (words?.length !== said.length) return [];
  return said.flatMap((word, i) => {
    if (!words[i][1]) return [];
    let from = i;
    let to = i;
    while (from > 0 && !/[.,;?!]$/.test(said[from - 1]) && i - from < 6) from--;
    while (to < said.length - 1 && !/[.,;?!]$/.test(said[to]) && to - i < 6) to++;
    return [{ word: word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""), near: said.slice(from, to + 1).map(bare) }];
  });
}

// The word that was stressed for this item, or null. The item has to contain it, and at
// least half of the item has to come from the same part of the sentence.
export function leanedOn(item, leaning) {
  const words = wordsIn(item);
  const long = [...words].filter((word) => word.length > 2);
  return leaning.find(({ word, near }) => words.has(bare(word)) && long.filter((w) => near.includes(w)).length * 2 >= long.length)?.word ?? null;
}

// The transcript, each word as heavy as it was spoken.
export function weighted(text, words) {
  const said = split(text);
  if (words?.length !== said.length) return [text];
  return said.flatMap((word, i) => {
    const node = document.createElement("span");
    node.textContent = word;
    node.style.setProperty("--weight", Math.round(200 + 700 * words[i][0]));
    node.style.animationDelay = `${i * 35}ms`;
    if (words[i][1]) node.className = "stressed";
    return i ? [" ", node] : [node];
  });
}
