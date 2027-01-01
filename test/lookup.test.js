import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { toLink } from "../public/lookup.js";
import { isAbout, likelySentences, lookUp, pickFlights, subject, withoutNamesakes } from "../src/lookup.js";

const words = (item) => {
  const { searchParams } = new URL(toLink(item).url);
  return searchParams.get("q") ?? searchParams.get("query");
};

test("the button repeats the search with route, place and date", () => {
  assert.equal(words({ kind: "flights", from: "Lyon", place: "Düsseldorf", iso_hint: "2027-01-08" }), "flights from Lyon to Düsseldorf on 2027-01-08");
  assert.equal(words({ kind: "places", topic: "sushi", place: "Brickell", iso_hint: null }), "sushi near Brickell");
  assert.equal(words({ kind: "web", topic: "tallest building", place: "Miami" }), "tallest building Miami");
});

test("what was said cannot change where a link goes", () => {
  const bad = "a&udm=2#x https://evil.example";
  for (const kind of ["flights", "hotels", "places", "shopping", "weather", "web", "unknown"]) {
    const item = { kind, topic: bad, place: bad, iso_hint: null };
    assert.equal(new URL(toLink(item).url).origin, "https://www.google.com");
    assert.ok(words(item).endsWith(bad));
  }
});

const flight = (price, hours, extra = {}) => ({
  price, totalDurationSeconds: hours * 3600, bookingUrl: "https://kiwi.com/u/x",
  outbound: {
    departureTime: "2027-01-12T22:35:00", arrivalTime: "2027-01-13T00:05:00", stops: 0, route: ["LYS", "DUS"],
    segments: [{ from: "LYS", to: "DUS", carrierName: "Eurowings" }],
  },
  ...extra,
});

test("flights keep the cheapest and the fastest", () => {
  const all = [flight(100, 30), flight(300, 1), ...Array.from({ length: 8 }, () => flight(120, 4))];
  const picked = pickFlights(all);
  assert.equal(picked.length, 5);
  assert.equal(picked.find((p) => p.tag === "Cheapest").flight.price, 100);
  assert.equal(picked.find((p) => p.tag === "Fastest").flight.price, 300);
  assert.deepEqual(pickFlights([]), []);
});

async function look(t, item, reply, { timeout = 1000 } = {}) {
  const asked = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    asked.push(raw ? JSON.parse(raw).params.arguments : Object.fromEntries(new URL(req.url, "http://x").searchParams));
    if (reply === "hang") return;
    if (typeof reply === "number") res.statusCode = reply;
    res.end(typeof reply === "string" ? reply : JSON.stringify(reply));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const config = { flightsUrl: url, hotelsUrl: url, weatherUrl: url, jobsUrl: url, remoteJobsUrl: url, pricesUrl: url, profileUrl: url, osmUrl: url, wikiUrl: url, lookupTimeoutMs: timeout };
  const result = lookUp({ config, item: { topic: "", from: "", place: "", iso_hint: null, ...item }, signal: new AbortController().signal, today: "2026-12-29" });
  return { result, asked };
}
const ROUTE = { kind: "flights", from: "Lyon", place: "Düsseldorf" };
const event = (itineraries) => `event: message\ndata: ${JSON.stringify({ result: { structuredContent: { itineraries } } })}\n\n`;

test("flights become rows, and only https links survive", async (t) => {
  const { result, asked } = await look(t, { ...ROUTE, iso_hint: "2027-01-12" }, event([flight(144, 1.5), flight(200, 2, { bookingUrl: "javascript:alert(1)" })]));
  const { items, note } = await result;
  assert.equal(asked[0].departureDate, "12/01/2027");
  assert.equal(note, "One way, 1 adult, Tue, Jan 12");
  assert.equal(items[0].value, "$144");
  assert.match(items[0].title, /^10:35.PM to 12:05.AM \+1$/);
  assert.equal(items[0].detail, "Cheapest, Tue, Jan 12, 1 h 30 min, direct, Eurowings");
  assert.equal(items[0].url, "https://kiwi.com/u/x");
  assert.equal(items[1].url, undefined);
});

test("flights without a date search the next 30 days", async (t) => {
  const { result, asked } = await look(t, ROUTE, event([flight(144, 1.5)]));
  await result;
  assert.deepEqual([asked[0].departureDate, asked[0].departureDateTo], ["30/12/2026", "28/01/2027"]);
});

for (const [name, item, reply, message] of [
  ["nothing found", ROUTE, event([]), /Nothing found/],
  ["service error", ROUTE, 500, /returned 500/],
  ["no answer", ROUTE, "hang", /took too long/],
  ["no origin", { ...ROUTE, from: "" }, event([]), /where the flight starts/],
  ["unknown kind", { kind: "other" }, {}, /cannot look that up/],
  ["no prices", { kind: "shopping", topic: "x" }, {}, /Nothing found/],
  ["forecast too far off", { kind: "weather", place: "Berlin", iso_hint: "2027-03-01" }, {}, /two weeks/],
  ["unknown place", { kind: "weather", place: "Xqzzt" }, [], /Could not find Xqzzt/],
]) {
  test(`lookup fails with a clear message: ${name}`, async (t) => {
    await assert.rejects((await look(t, item, reply, { timeout: 200 })).result, message);
  });
}

const HOME = { name: "Brickell, Miami", area: "Miami, Florida, United States", lat: 25.762, lon: -80.192 };
const bank = (name, lat) => ({ name, lat: String(lat), lon: "-80.192", address: { road: "Main St" } });

test("places near you are searched around you, nearest first", async (t) => {
  const { result, asked } = await look(t, { kind: "places", topic: "banks", home: HOME }, [bank("Far", 25.79), bank("Near", 25.763), bank("Mid", 25.77)], { timeout: 4000 });
  assert.deepEqual((await result).items.map((i) => i.title), ["Near", "Mid", "Far"]);
  assert.equal((await result).items[0].detail, "0.1 mi, Main St");
  assert.equal(asked[0].bounded, "1");
});

test("jobs: a starter sees no senior roles, and nobody sees jobs without a place", async (t) => {
  const job = (title, displayName = "Miami, Florida, USA") => ({ title, companyName: "Acme", jobLocation: displayName && { displayName }, detailsPageUrl: "https://www.dice.com/x" });
  const reply = `data: ${JSON.stringify({ result: { structuredContent: { data: [job("Senior Engineer"), job("Support Technician"), job("Junior Analyst", null), job("Junior Analyst", "Washington, District of Columbia, USA")] } } })}\n\n`;
  const { result, asked } = await look(t, { kind: "jobs", topic: "jobs for 22-year-olds", home: HOME, starter: true }, reply);
  assert.deepEqual((await result).items.map((i) => i.title), ["Support Technician"]);
  assert.deepEqual([asked.map((a) => a?.keyword).includes("junior"), asked.find((a) => a?.keyword).location], [true, HOME.area]);
});

test("pages that only share a word with the question are left out", () => {
  assert.equal(isAbout("jobs hiring 22-year-olds", { title: "Steve Jobs", extract: "Steven Paul Jobs was an American businessman." }), false);
  assert.equal(isAbout("tallest building in Miami", { title: "List of tallest buildings in Miami", extract: "" }), true);
  assert.equal(isAbout("What does MRR mean", { title: "MRR", extract: "MRR may refer to: Monthly recurring revenue" }), true);
});

test("a question is searched by its subject", () => {
  for (const [question, about] of [
    ["how vaccines work", "vaccines"], ["How do vaccines work?", "vaccines"], ["meaning of EBITDA", "EBITDA"], ["What does MRR mean", "MRR"],
    ["tallest building", "tallest building"], ["The Who", "The Who"], ["how black holes form", "black holes"], ["how do planes fly", "planes"], ["how bridges are made", "bridges"], ["how tall is Everest", "tall is Everest"], ["work", "work"],
  ]) assert.equal(subject(question), about);
});

test("a band sharing its name with the subject is left out, unless it was asked for", () => {
  const vaccine = { title: "Vaccine", description: "Substance that stimulates immunity" };
  const band = { title: "The Vaccines", description: "English indie rock band" };
  assert.deepEqual(withoutNamesakes([band, vaccine], "how vaccines work"), [vaccine]);
  assert.equal(withoutNamesakes([band, vaccine], "The Vaccines").length, 2);
  assert.equal(withoutNamesakes([band, vaccine], "vaccines band").length, 2);
  const songs = [{ title: "Plane" }, { title: "Paper Planes", description: "2007 song by M.I.A." }];
  assert.equal(withoutNamesakes(songs, "how do planes fly").length, 1);
  assert.equal(withoutNamesakes(songs, "who wrote paper planes").length, 2);
  assert.equal(isAbout("Inception release date", { title: "Inception", extract: "A 2010 film." }), true);
  assert.equal(withoutNamesakes([{ title: "Inception", description: "2010 film" }], "inception release date").length, 1);
});

test("a busy service is asked once more", async (t) => {
  let calls = 0;
  const server = http.createServer((req, res) => {
    if (++calls === 1) { res.writeHead(429, { "retry-after": "1" }); return res.end(); }
    res.end(JSON.stringify({ query: { pages: [{ index: 1, title: "Vaccine", extract: "", canonicalurl: "https://en.wikipedia.org/wiki/Vaccine" }] } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const config = { wikiUrl: `http://127.0.0.1:${server.address().port}`, lookupTimeoutMs: 5000 };
  const { items } = await lookUp({ config, item: { kind: "web", topic: "how vaccines work", place: "" }, signal: new AbortController().signal, today: "2026-12-29" });
  assert.deepEqual([items[0].title, calls], ["Vaccine", 2]);
});

const RAYLEIGH = "Rayleigh scattering is the scattering of light by particles much smaller than its wavelength. It was named after Lord Rayleigh in the nineteenth century.\n\n== Sky ==\nThis scattering is the reason for the blue color of the daytime sky. The sky is seen from the ground.";

test("sentences that may explain the question come first", () => {
  assert.equal(likelySentences(RAYLEIGH, "why is the sky blue")[0], "This scattering is the reason for the blue color of the daytime sky.");
  assert.deepEqual(likelySentences(RAYLEIGH, "why do cats purr"), []);
});

test("a why question shows the article Gemma named, in Wikipedia's words", async (t) => {
  const replies = ['{"articles":["Rayleigh scattering","Made up","Sky"],"words":["wavelength","light","air","shorter","scatter","molecules"]}', '{"best":[1,99]}'];
  const server = http.createServer((req, res) => {
    if (req.url === "/api/chat") return res.end(`${JSON.stringify({ message: { content: replies.shift() }, done: true })}\n`);
    const title = new URL(req.url, "http://x").searchParams.get("gsrsearch");
    res.end(JSON.stringify(title === "Made up" ? {} : { query: { pages: [{ title, extract: RAYLEIGH, canonicalurl: "https://en.wikipedia.org/wiki/Rayleigh_scattering" }] } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const config = { wikiUrl: url, ollamaUrl: url, models: ["m"], keepAlive: "1m", idleTimeoutMs: 1000, totalTimeoutMs: 2000, lookupTimeoutMs: 5000 };
  const { items } = await lookUp({ config, item: { kind: "web", topic: "sky color", place: "", question: "why is the sky blue" }, signal: new AbortController().signal, today: "2026-12-29" });
  assert.deepEqual(items.map((i) => [i.title, i.detail]), [["Rayleigh scattering", "This scattering is the reason for the blue color of the daytime sky."]]);
});

test("prices are the matching offers in dollars, cheapest first", async (t) => {
  const offer = (name, amount, currency = "USD", url = "https://www.shop.example/p") => ({ title: name, variants: [{ title: "Black", url, price: { amount, currency } }] });
  const products = [offer("Sony WH-1000XM5", 29999), offer("Sony WH1000XM5 Refurbished", 17999), offer("Case for headphones", 900), offer("Sony WH-1000XM5", 5, "TZS"), offer("Sony WH-1000XM5", 1, "USD", "javascript:alert(1)")];
  const { result, asked } = await look(t, { kind: "shopping", topic: "price of Sony WH-1000XM5" }, { result: { structuredContent: { products } } });
  assert.deepEqual((await result).items.map((i) => [i.value, i.detail]), [["$180", "shop.example"], ["$300", "shop.example"]]);
  assert.equal(asked[0].catalog.query, "Sony WH-1000XM5");
});

test("a question about an amount puts sentences with a number first", () => {
  const text = "Mount Everest is the highest mountain on Earth above sea level. The height of Mount Everest was measured as 8,848 metres in 2020.";
  assert.match(likelySentences(text, "how tall is Mount Everest?", [], true)[0], /8,848/);
});
