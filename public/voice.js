// The headline is the level meter. Each letter's weight is how loud you were a
// moment ago, so your voice travels through the words from left to right.
const LAG_MS = 45; // per letter
const THIN = 100;
const HEAVY = 900;
const REST = 500;
const still = matchMedia("(prefers-reduced-motion: reduce)");

export function createVoice(node) {
  const letters = [];
  for (const line of node.querySelectorAll("span")) {
    line.replaceChildren(...[...line.textContent].map((char) => {
      const letter = document.createElement("i");
      letter.textContent = char;
      if (char.trim()) letters.push(letter);
      return letter;
    }));
  }

  let mode = "idle"; // idle | live | busy
  let started = 0;
  let loud = 0;
  let trail = []; // [time, loudness], newest first

  const set = (letter, weight) => { letter.style.fontWeight = Math.round(weight); };

  function draw(now) {
    if (mode === "live") {
      let at = 0;
      letters.forEach((letter, i) => {
        while (at < trail.length - 1 && trail[at][0] > now - i * LAG_MS) at++;
        set(letter, THIN + (HEAVY - THIN) * (trail[at]?.[1] ?? 0));
      });
    } else if (mode === "busy") {
      const turn = still.matches ? 0 : (now - started) / 260;
      letters.forEach((letter, i) => set(letter, REST + 350 * Math.sin(turn - i * 0.42)));
    } else {
      // Settle back to the resting weight, first letter first.
      const age = still.matches ? Infinity : now - started;
      letters.forEach((letter, i) => {
        const t = Math.min(1, Math.max(0, (age - i * 22) / 420));
        set(letter, THIN + (REST - THIN) * (1 - (1 - t) ** 3));
      });
      if (age > 420 + letters.length * 22) return;
    }
    requestAnimationFrame(draw);
  }

  started = performance.now();
  requestAnimationFrame(draw);
  return {
    level(value) {
      // Rises with the voice, falls more slowly, so syllables stay readable.
      loud = Math.max(Math.min(1, value ** 0.6 * 1.15), loud * 0.88);
      document.documentElement.style.setProperty("--loud", loud.toFixed(3)); // the dial around the button
      trail.unshift([performance.now(), loud]);
      trail.length = Math.min(trail.length, 240);
    },
    mode(next) {
      if (mode === next) return;
      const parked = mode === "idle" && performance.now() - started > 420 + letters.length * 22;
      mode = next;
      started = performance.now();
      loud = 0;
      trail = [];
      document.documentElement.style.setProperty("--loud", 0);
      if (parked) requestAnimationFrame(draw);
    },
  };
}
