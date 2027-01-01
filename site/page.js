const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

// The app's headline: a voice runs through the letters once, then they settle.
const letters = [];
for (const line of document.querySelectorAll("#voice span")) {
  line.replaceChildren(...[...line.textContent].map((char) => {
    const letter = document.createElement("i");
    letter.textContent = char;
    if (char.trim()) letters.push(letter);
    return letter;
  }));
}
if (!still) {
  const started = performance.now();
  requestAnimationFrame(function draw(now) {
    const age = now - started;
    letters.forEach((letter, i) => {
      const t = age - i * 45;
      const wave = 480 + 420 * Math.sin(t / 170);
      const settle = Math.min(1, Math.max(0, (t - 1100) / 500));
      letter.style.fontWeight = Math.round(t < 0 ? 100 : wave + (500 - wave) * settle);
    });
    if (age < 1600 + letters.length * 45) requestAnimationFrame(draw);
  });
}

// Each word's weight, as Kinetix measured it in two readings of the same sentence.
const WORDS = "I need to send Marco the pitch deck by Friday, book the flight to Berlin, and message Anna that I’m running late.".split(" ");
const READINGS = {
  Berlin: [270, 270, 270, 368, 438, 403, 333, 312, 396, 487, 270, 494, 550, 522, 900, 620, 564, 543, 571, 550, 585, 557],
  Marco: [270, 270, 270, 382, 900, 655, 319, 375, 382, 473, 270, 466, 529, 501, 522, 606, 536, 508, 557, 522, 550, 522],
};
const said = document.getElementById("said");
const spans = WORDS.map((word) => {
  const span = document.createElement("span");
  const name = word.replace(",", "");
  if (!READINGS[name]) { span.textContent = word; return span; }
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = name;
  button.setAttribute("aria-label", `Stress ${name}`);
  button.addEventListener("click", () => lean(name));
  span.append(button, word.slice(name.length));
  return span;
});
said.append("“", ...spans.flatMap((span, i) => (i ? [" ", span] : [span])), "”");

function lean(name) {
  spans.forEach((span, i) => {
    span.style.fontWeight = READINGS[name][i];
    const button = span.querySelector("button");
    button?.setAttribute("aria-pressed", String(button.textContent === name));
  });
  for (const task of document.querySelectorAll(".task")) task.toggleAttribute("data-on", task.dataset.word === name);
}
lean("Berlin");

// Rewind's 30 seconds, drawn as bars. A picture, not a recording.
document.getElementById("loop").append(...Array.from({ length: 64 }, (_, i) => {
  const bar = document.createElement("i");
  const phrase = Math.abs(Math.sin(i * 0.21) * Math.sin(i * 0.083 + 0.6));
  bar.style.height = `${Math.round(8 + 92 * phrase * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.9))))}%`;
  return bar;
}));

// Get Kinetix: commands for a human, a prompt for an AI. Without this script, both show.
const picks = [...document.querySelectorAll(".pick button")];
function pick(chosen) {
  for (const button of picks) {
    const on = button === chosen;
    button.setAttribute("aria-pressed", String(on));
    document.getElementById(button.getAttribute("aria-controls")).hidden = !on;
  }
}
for (const button of picks) button.addEventListener("click", () => pick(button));
pick(picks[0]);
document.querySelector(".pick").hidden = false;

for (const button of document.querySelectorAll("[data-copy]")) {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    const block = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(block.textContent);
      button.textContent = "Copied";
    } catch {
      getSelection().selectAllChildren(block);
      button.textContent = "Selected, now copy";
    }
    setTimeout(() => { button.textContent = label; }, 1600);
  });
}
