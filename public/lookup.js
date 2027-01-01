// The button under live results: the same search on a full site.
const SITES = {
  flights: ["All flights", (q) => `https://www.google.com/travel/flights?q=${q}`],
  hotels: ["All hotels", (q) => `https://www.google.com/travel/search?q=${q}`],
  places: ["Open map", (q) => `https://www.google.com/maps/search/?api=1&query=${q}`],
  jobs: ["All jobs", (q) => `https://www.google.com/search?udm=8&q=${q}`],
  shopping: ["See prices", (q) => `https://www.google.com/search?udm=28&q=${q}`],
  weather: ["Full forecast", (q) => `https://www.google.com/search?q=${q}`],
  web: ["Search the web", (q) => `https://www.google.com/search?q=${q}`],
};

export function toLink({ kind, topic = "", from = "", place = "", iso_hint, near, starter }, home) {
  if (near && !place) place = home?.area ?? "";
  const [label, url] = SITES[kind] ?? SITES.web;
  const words = {
    flights: [from && `flights from ${from}`, !from && "flights", place && `to ${place}`],
    hotels: ["hotels", place && `in ${place}`],
    weather: ["weather", place && `in ${place}`],
    jobs: [starter && "entry level", /\bjobs?\b/i.test(topic) ? topic.replace(/\b(?:for )?\d+[- ]years?[- ]olds?\b/i, "").trim() : `${topic} jobs`, place ? `near ${place}` : near && "near me"],
    places: [topic, near && !place && "near me", place && place !== topic && `near ${place}`],
  }[kind] ?? [topic, !topic.toLowerCase().includes(place.toLowerCase()) && place];
  if (iso_hint && ["flights", "hotels", "weather"].includes(kind)) words.push(`on ${iso_hint}`);
  return { label, url: url(encodeURIComponent(words.filter(Boolean).join(" "))) };
}
