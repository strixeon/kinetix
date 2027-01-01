import test from "node:test";
import assert from "node:assert/strict";
import { normalize } from "../src/task.js";

const lookup = (topic, extra = {}) => ({ title: topic, kind: "web", topic, from: "", place: "", when: "", ...extra });
const task = (title, due = "") => ({ title, priority: "normal", due });
const draft = (recipient, body, channel = "message") => ({ recipient, channel, body });
const run = (input, data, done = true) => normalize({ lookups: [], tasks: [], deadlines: [], drafts: [], ...data }, input, new Date(2026, 11, 29), done);

test("messages to one person become one draft", () => {
  const { drafts } = run("Tell Sarah the launch moved and also tell her we need logos.", {
    drafts: [draft("Sarah", "The launch moved."), draft("Tom", "Hi."), draft("sarah", "Tell her we need logos.")],
  });
  assert.deepEqual(drafts.map((d) => d.body), ["The launch moved. We need logos.", "Hi."]);
  assert.equal(run("Tell Ana X, tell her Y", { drafts: [draft("Ana", "X"), draft("her", "Y")] }).drafts[0].body, "X. Y");
});

test("an email and a text to one person stay apart when both were asked for", () => {
  const drafts = [draft("Ana", "One.", "email"), draft("Ana", "Two.")];
  assert.equal(run("Email Ana one and text Ana two", { drafts }).drafts.length, 2);
  assert.equal(run("Tell Ana one and tell her two", { drafts }).drafts.length, 1);
});

test("a task that only repeats a draft is dropped, other tasks are not", () => {
  const input = "Email Marco the pitch deck, tell him our MRR is up, and tell Zoe hi by Monday.";
  const data = { tasks: [task("Tell Marco our MRR is up"), task("Email Marco the pitch deck", "Monday"), task("Call the bank")], drafts: [draft("Marco", "Our MRR is up.")] };
  const result = run(input, data);
  assert.deepEqual(result.tasks.map((t) => t.title), ["Call the bank", "Email Marco the pitch deck"]);
  assert.equal(result.deadlines.length, 1);
  // Until the drafts are complete, what is on screen must not change place.
  assert.deepEqual(run(input, data, false).tasks.map((t) => t.title), ["Call the bank"]);
});

test("a topic that was only mentioned is not looked up", () => {
  for (const [input, topic] of [
    ["Email David that our MRR hit 40k and also tell him the churn KPI is down.", "MRR"],
    ["Tell Marco to check the churn KPI before the board call.", "churn KPI"],
    ["Send the investors an update that MRR grew, and also tell them we need intros to fintech funds.", "fintech funds"],
    ["Send the deck to Marco. Book flights to Berlin.", "flights Berlin"],
    ["Dentist for Leo is on January 12th.", "dentist Leo"],
    ["I need to review our MRR numbers.", "MRR"],
  ]) assert.equal(run(input, { lookups: [lookup(topic)] }).lookups.length, 0, input);
});

test("a requested lookup stays, also next to a message", () => {
  for (const [input, topic] of [
    ["check flights from Lyon to Oslo", "flights Lyon to Oslo"],
    ["What does MRR mean?", "MRR"],
    ["Tell Ana our MRR is up and look up what MRR means.", "MRR"],
    ["Text Leon that I'm late, and check flights to Oslo.", "flights Oslo"],
    ["I need to find a hotel in Rome", "hotel"],
    ["Is there a good sushi place near Brickell", "sushi"],
    ["cheap flights to Rome", "flights Rome"],
    ["cerca voli da Milano a Parigi", "voli Milano Parigi"],
  ]) assert.equal(run(input, { lookups: [lookup(topic)] }).lookups.length, 1, input);
  assert.equal(run("check flights to Oslo", { lookups: [lookup("flights to Oslo")] }).lookups[0].kind, "flights");
});

test("near me and job searches are recognized", () => {
  const settled = (input, topic, extra) => run(input, { lookups: [lookup(topic, extra)] }).lookups[0];
  const banks = settled("look for banks near me", "banks near me", { kind: "places", place: "me" });
  assert.deepEqual([banks.near, banks.place, banks.topic], [true, "", "banks"]);
  const jobs = settled("what jobs near me are hiring 22-year-olds?", "jobs for 22-year-olds");
  assert.deepEqual([jobs.kind, jobs.near, jobs.starter], ["jobs", true, true]);
  assert.equal(settled("find sushi in Miami", "sushi", { kind: "places", place: "Miami" }).near, undefined);
  assert.equal(settled("where is the Eiffel Tower", "Eiffel Tower", { kind: "places" }).near, undefined);
  assert.equal(settled("who was Steve Jobs", "Steve Jobs").kind, "web");
  assert.equal(settled("what's the weather tomorrow", "weather", { kind: "weather" }).near, true);
});

test("a why question keeps its own words", () => {
  const ask = (input, topic) => run(input, { lookups: [lookup(topic)] }).lookups[0].question;
  assert.equal(ask("Buy milk, and why is the ocean salty?", "ocean salinity"), "why is the ocean salty?");
  assert.equal(ask("What does MRR mean?", "MRR"), "What does MRR mean?");
  assert.equal(ask("look up the Eiffel Tower", "Eiffel Tower"), undefined);
});

test("what the model passed over is added from the words themselves", () => {
  const ceo = run("Let the CEO know our MRR passed 50k, and let her know churn is flat.", { tasks: [task("Let the CEO know our MRR passed 50k")] });
  assert.deepEqual([ceo.tasks.length, ceo.drafts.length], [0, 1]);
  assert.match(ceo.drafts[0].body, /MRR passed 50k.*churn is flat/i);
  const lena = run("Message Lena that ARR is up and tell her I'll call tonight.", { drafts: [draft("Lena", "ARR is up")] });
  assert.equal(lena.drafts[0].body, "ARR is up. I'll call tonight.");
  const dentist = run("Dentist for Leo is on January 12th at 9:30am. I need to buy milk.", { tasks: [task("Buy milk")] });
  assert.deepEqual(dentist.deadlines.map((d) => [d.event, d.iso_hint]), [["Dentist for Leo", "2027-01-12"]]);
  assert.equal(run("What does MRR mean?", {}).lookups[0].question, "What does MRR mean?");
});

test("nothing is added twice, or made up", () => {
  const same = run("Text Sam that I can do pickup today but I'll be ten minutes late.", { drafts: [draft("Sam", "I can do pickup today, but I'll be 10 minutes late.")] });
  assert.equal(same.drafts[0].body, "I can do pickup today, but I'll be 10 minutes late.");
  for (const input of ["What a day. Buy milk.", "When I get home I need to buy milk.", "Email Priya the milk report.", "I'm on time. Buy milk."]) {
    const { drafts, lookups, deadlines } = run(input, { tasks: [task("Buy milk")] });
    assert.deepEqual([drafts, lookups, deadlines], [[], [], []], input);
  }
});

test("a task does not borrow the date of the event before it", () => {
  const flowers = { ...task("Buy flowers"), due: "March 3rd" };
  const { deadlines } = run("Mum's birthday is on March 3rd. Buy her flowers.", { tasks: [flowers] });
  assert.deepEqual(deadlines.map((d) => d.event), ["Mum's birthday"]);
  assert.equal(run("Buy flowers by March 3rd.", { tasks: [flowers] }).deadlines.length, 1);
  assert.equal(run("The report is due Friday. Send it to Ana.", { tasks: [{ ...task("Send report"), due: "Friday" }] }).deadlines[0].event, "Send report");
});
