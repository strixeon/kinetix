import test from "node:test";
import assert from "node:assert/strict";
import { correctCities, fixHeard, soundsLike } from "../src/cities.js";

// The second hearing is given here; null means there should not be one.
const correct = (first, second = first) => correctCities(first, async (hint) => {
  assert.notEqual(second, null, `unexpected second hearing, hint: ${hint}`);
  return second;
});

test("misheard cities are corrected from a second hearing", async () => {
  for (const [first, second, meant] of [
    ["Check flights from Bruno to Madrid.", "Check flights from Brno to Madrid.", "Check flights from Brno to Madrid."],
    ["Find a hotel in Ismi for next Friday.", "Find a hotel in Izmir for next Friday.", "Find a hotel in Izmir for next Friday."],
    ["Look for flights to the Brovnik in May.", "Look for flights to Dubrovnik in May.", "Look for flights to Dubrovnik in May."],
    ["What's the weather in or who's tomorrow?", "What's the weather in Orhus tomorrow?", "What's the weather in Aarhus tomorrow?"],
  ]) assert.equal(await correct(first, second), meant);
});

test("a near miss is corrected without help", async () => {
  assert.equal(await correct("Check flights from Leon to Dusseldorf."), "Check flights from Lyon to Düsseldorf.");
  assert.equal(await correct("What's the weather in Leel tomorrow?"), "What's the weather in Lille tomorrow?");
  assert.equal(await correct("Find a hotel in Baselville next Friday."), "Find a hotel in Basel for next Friday.");
});

test("people keep their names, whatever the hint suggested", async () => {
  for (const [first, second] of [
    ["Book a flight to Berlin and text Leon that I'm late.", "Book a flight to Berlin and text Lyon that I'm late."],
    ["Send the deck to Leon and Czech flights to Rome.", "Send the deck to Lyon and Czech flights to Rome."],
    ["Book a hotel for Leon and Anna.", "Book a hotel for Lyon and Anna."],
    ["Find a hotel near the office, then call Bruno.", "Find a hotel near the office, then call Brno."],
  ]) assert.equal(await correct(first, second), first);
});

test("towns that are not listed, or are explained, stay as heard", async () => {
  assert.equal(await correct("Check flights to Parma tomorrow.", null), "Check flights to Parma tomorrow.");
  assert.equal(await correct("Find a hotel in Galveston for Friday."), "Find a hotel in Galveston for Friday.");
  assert.equal(await correct("Check flights to Leon, Mexico."), "Check flights to Leon, Mexico.");
});

test("speech without a travel request is only heard once", async () => {
  for (const text of ["Leon needs the investor deck by Friday.", "Email David that our MRR hit 40k.", ""]) assert.equal(await correct(text, null), text);
});

// Replies in turn, one per listen after the first.
const listens = (...replies) => async () => replies.shift() ?? assert.fail("listened too often");

test("a short hint is tried when the long one did not help", async () => {
  const said = "What's the weather in Rockall tomorrow?";
  assert.equal(await correctCities(said, listens(said, "What's the weather in Wrocław tomorrow?")), "What's the weather in Wrocław tomorrow?");
});

test("a real town heard the same twice is not turned into a city", async () => {
  const said = "Find a hotel in Corby for Saturday.";
  assert.equal(await correctCities(said, listens(said, "Find a hotel in Corfu for Saturday.")), said);
  assert.equal(await correctCities("What's the weather in Tauranga tomorrow?", listens()), "What's the weather in Tauranga tomorrow?");
});

test("nobody tells a city something: Lyon is Leon there", async () => {
  assert.equal(await correctCities("Check flights from Lyon to Oslo and call Lyon.", listens()), "Check flights from Lyon to Oslo and call Leon.");
  assert.equal(await correctCities("Tell Lyon I'm late.", listens()), "Tell Leon I'm late.");
  assert.equal(await correctCities("Call Lyon airport.", listens()), "Call Lyon airport.");
});

test("lookalikes are settled by offering both", async () => {
  const austin = "Find a hotel in Austin for Friday.";
  assert.equal(await correctCities(austin, listens(austin)), austin);
  assert.equal(await correctCities(austin, listens("Find a hotel in Ostend for Friday.")), "Find a hotel in Ostend for Friday.");
  const tour = "Find a hotel and tours for Friday.";
  assert.match(await correctCities(tour, async () => tour), /hotel and tours/);
  assert.equal(await correctCities(tour, listens("Find a hotel in Tours for Friday.")), "Find a hotel in Tours for Friday.");
});

test("a hotel and tour is Tours only when no place is named", async () => {
  const [weak, strong] = ["Find a hotel and tour for Friday.", "Find a hotel in Tours for Friday."];
  assert.equal(await correctCities(weak, listens(weak, strong)), strong);
  assert.equal(await correctCities(weak, async () => weak), weak);
  assert.equal(await correctCities("Find a hotel and tour in Rome.", listens("Find a hotel and tour in Rome.")), "Find a hotel and tour in Rome.");
  assert.equal(await correctCities("Find a hotel and tours for Friday.", async (hint) => (/France/.test(hint) ? strong : "Find a hotel and tours for Friday.")), "Find a hotel and tours for Friday.");
  assert.equal(await correctCities("Find a restaurant in tours for tonight.", listens()), "Find a restaurant in Tours for tonight.");
});

test("a place heard differently each time is matched to the closest city", async () => {
  const marseille = "Find a hotel in Marasilas near the port.";
  const guess = "Find a hotel in Mauritius near the port.";
  assert.equal(await correctCities(marseille, listens(guess, guess)), "Find a hotel in Marseille near the port.");
});

test("cities that sound the same are offered as a choice", () => {
  assert.deepEqual(soundsLike("Find a hotel in Medina for Friday.")[0][1][0], "Modena");
  assert.deepEqual(soundsLike("Tell Ana I'm in Medina."), []);
});

test("a city written as other words is recognised", () => {
  for (const [said, meant] of [
    ["Check flights from our yard show to Madrid.", "Check flights from Ajaccio to Madrid."],
    ["What's the weather in a gaddy tomorrow?", "What's the weather in Agadir tomorrow?"],
    ["Find a hotel Montpelier for next Friday.", "Find a hotel in Montpellier for next Friday."],
    ["Find a hotel in Wojful next Friday.", "Find a hotel in Łódź for next Friday."],
    ["Check flights from loads to Paris.", "Check flights from Łódź to Paris."],
    ["Find a hotel in Accrafo next Friday.", "Find a hotel in Accra for next Friday."],
  ]) assert.equal(fixHeard(said), meant);
});

test("people, countries and ordinary words are not taken for cities", async () => {
  for (const said of [
    "Email the flight details to Ben.", "Send the hotel address to Kelly and Lindsay.", "Book a flight to Rome for Kelly.", "Find flights to Oman.",
    "Check flights to Dhaka.", "Find flights to you.", "Find a hotel in below average weather.", "Find a hotel and burgers.", "Find a hotel near the office.", "Find a hotel in the city center for Friday.", "Look for flights in May.",
    "Find a hotel in a quiet area for Friday.", "Find a hotel near Kelly's place.", "Book a flight to mama for Friday.", "Find a hotel near Madeleine.", "Find loads of hotels in Rome.", "Find a hotel in Woodford for Friday.", "Find a hotel in the wood for Friday.", "Find a hotel for Friday.", "Find a hotel and a pizza place.",
  ]) {
    assert.equal(fixHeard(said), said);
    if (/Ben|Kelly/.test(said)) assert.equal(await correctCities(said, async (hint) => said.replace("Ben", "Bern").replace("Kelly", "Cali")), said);
  }
});
