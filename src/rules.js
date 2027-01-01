// Routing rules the model is told about but, above all the small one, does not always
// follow: one draft per person, and lookups only on request.

const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const FILLER = new Set("a an the to of for in on at and or that is are was be our my your his her him them they it its we i you me also please about with from this update message email text note".split(" "));
const content = (s) => words(s).filter((word) => !FILLER.has(word));

const LEAD = String.raw`^(?:(?:ok|okay|so|and|then|also|please|oh|now|first|finally|i|we|really|just|need to|have to|must|should|want to|gotta|got to)[\s,]+)*`;
const TELL = new RegExp(`${LEAD}(?:tell|text|e-?mail|message|ping|remind|ask|write to|let \\S+(?: \\S+)? know|send .*\\b(?:message|email|text|note|update)\\b)`, "i");
const ACTION = new RegExp(`${LEAD}(?:book|buy|order|send|call|pay|sign|update|review|finish|write|prepare|schedule|submit|cancel|renew|pick up|start)\\b`, "i");
const REQUEST = /\b(?:look(?:ing)? (?:up|for|into)|search|check|compare|find|google|show me|tell me|see if|wonder(?:ing)?|what|what's|who|where|which|why|how|is there|are there)\b|\?$/i;
const STATEMENT = /\b(?:is|are|was|were|has|have|need|will)\b|'s\b/i;

// Splits speech where a new instruction starts. "Tell him to check X" stays whole.
const VERBS = "why|tell|text|e-?mail|message|ask|remind|let|send|book|buy|order|call|check|look|search|compare|find|google|what|what's|how|where|who|is there|are there|show";
const clauses = (input) => input
  .split(new RegExp(`(?<=[.!?])\\s+|(?:,\\s*|\\s+)(?:and|then)\\s+(?=(?:(?:also|then|please)\\s+)*(?:${VERBS})\\b)|,\\s*(?=(?:${VERBS})\\b)`, "i"))
  .map((clause) => clause.trim()).filter(Boolean);

const asksToLookUp = (clause) => !TELL.test(clause) && !ACTION.test(clause) && (REQUEST.test(clause) || !STATEMENT.test(clause));

// Keeps a lookup unless what it is about was only mentioned in a message, a task or a
// statement. Speech in other languages matches none of these, so the model decides.
export function wasRequested(lookup, input) {
  const all = clauses(input);
  const about = content(`${lookup.topic} ${lookup.place}`);
  const mentions = all.map((clause) => { const said = new Set(words(clause)); return about.filter((word) => said.has(word)).length; });
  const most = Math.max(...mentions);
  return all.some((clause, i) => mentions[i] === most && asksToLookUp(clause));
}

const PRONOUN = /^(?:her|him|them|they|she|he)$/i;
const person = (s) => s.toLowerCase().replace(/^(?:the|my|our)\s+/, "").trim();
const sentence = (s) => (/[.!?…]$/.test(s) ? s : `${s}.`);

// "Tell them the review moved." is the instruction, not the message.
function withoutInstruction({ recipient, body }) {
  const name = person(recipient).replace(/[^\p{L}\p{N} ]/gu, "");
  const rest = body.replace(new RegExp(`^(?:also )?(?:tell|text|email|message)\\s+(?:(?:the|my|our) )?(?:${name || "them"}|her|him|them)\\s+(?:that )?`, "i"), "");
  return rest.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
}

// One draft per person, unless they asked for both an email and a text.
export function joinDrafts(drafts, input) {
  const both = /\be-?mail\b/i.test(input) && /\b(?:text|message)\b/i.test(input);
  const joined = [];
  for (const draft of drafts) {
    const body = withoutInstruction(draft);
    const same = PRONOUN.test(draft.recipient)
      ? joined.at(-1)
      : joined.find((d) => person(d.recipient) === person(draft.recipient) && !(both && d.channel !== draft.channel));
    if (!same) joined.push({ ...draft, body });
    else if (!same.body.includes(body)) same.body = `${sentence(same.body)} ${body}`;
  }
  return joined;
}

export const isMessage = (task) => TELL.test(task.title);

// Whether a task such as "Tell Marco our MRR is up" only repeats a draft.
export function repeatsDraft(task, drafts) {
  const title = new Set(words(task.title));
  return drafts.some((draft) => {
    const names = words(person(draft.recipient));
    if (!names.some((name) => title.has(name)) && !["her", "him", "them"].some((word) => title.has(word))) return false;
    const rest = content(task.title).filter((word) => !names.includes(word) && !/^(?:tell|ask|send|remind|ping|let|know|write)$/.test(word));
    const said = new Set(words(draft.body));
    return rest.filter((word) => said.has(word)).length * 2 >= rest.length;
  });
}

const NEARBY = /\b(?:near(?:est)?(?: to)? (?:me|here|us|by)|nearby|nearest|closest|around here|around me|close by|close to me|in my (?:area|city|town|neighbou?rhood))\b/i;
const JOBS = /\b(?:job|jobs|hiring|vacanc\w+|internships?|job openings?)\b/i;
const JOB_SEARCH = /\b(?:hiring|vacanc\w+|job openings?|internships?|jobs? (?:near|in|for|at|around|openings?)|(?:find|look(?:ing)? for|search(?:ing)?(?: for)?|any|need) (?:[\w-]+ ){0,4}jobs?)\b/i;
// "what a day" and "when I get home" are not questions.
const QUESTION = /\b(?:why|how come|what causes?|(?:what|who|when|where|which|how)(?:'s| is| are| was| were| do| does| did| can| will| many| much| long| far| old| tall| big| high| deep| fast| often| invented| wrote| won| discovered| \w+ (?:is|are|was|were|do|does|did))|is there|are there)\b/i;
const STARTER = /\b(?:1[4-9]|2[0-5])[- ]years?[- ]olds?\b|\b(?:entry[- ]level|junior|students?|teen\w*|graduates?|no experience|first job)\b/i;

// Settles what a lookup is about in code: whether it means "near me", and whether it
// is a job search, for which the model has no kind of its own.
export function settle(lookup, input) {
  const about = `${lookup.title} ${lookup.topic}`;
  const jobs = JOBS.test(about) && JOB_SEARCH.test(input) && !/steve jobs/i.test(input);
  const kind = jobs ? "jobs" : lookup.kind === "web" && /\bflights?\b/i.test(lookup.topic) ? "flights" : lookup.kind;
  const place = /^(?:me|here|us|near me|near here|nearby|my .*|current location|around here)$/i.test(lookup.place) ? "" : lookup.place;
  const topic = lookup.topic.replace(NEARBY, "").replace(/\s+/g, " ").trim() || lookup.topic;
  const result = { ...lookup, kind, place, topic };
  const nearby = NEARBY.test(`${about} ${input}`);
  const named = kind === "places" && !nearby && /\p{Lu}/u.test(topic.slice(1)); // a landmark, not a sort of place
  if (!place && ["places", "jobs", "hotels", "weather"].includes(kind) && !named) result.near = true;
  if (jobs && STARTER.test(input)) result.starter = true;
  if (kind === "web") {
    // The topic often loses the question: "why is the ocean salty" becomes "ocean salinity".
    const about = new Set(content(`${lookup.title} ${topic}`));
    const why = clauses(input).filter((clause) => QUESTION.test(clause) && content(clause).some((word) => about.has(word)));
    if (why.length) result.question = why[0].slice(why[0].search(QUESTION)).slice(0, 200);
  }
  return result;
}

const SAYS = new RegExp(`${LEAD}(?:tell|text|e-?mail|message|remind|let) ((?:(?:the|my|our) )?[\\p{L}'-]+)(?: know(?: that)?| (?:that|saying)|(?= (?:i|we|i'm|i'll|i've|we're|we'll|we've)\\b)) (.+)$`, "iu");
const capital = (s) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
const near = (word, others) => others.some((other) => other.slice(0, 4) === word.slice(0, 4));

// Messages the model forgot, or half forgot: "tell Ana that X" always says who and what.
export function addMissedMessages(drafts, input) {
  const result = drafts.map((draft) => ({ ...draft }));
  let last = null;
  for (const clause of clauses(input)) {
    const match = SAYS.exec(clause);
    if (!match || /^(?:me|us|myself)$/i.test(match[1])) continue;
    const name = PRONOUN.test(match[1]) ? last : person(match[1]);
    if (!name) continue;
    last = name;
    const body = sentence(capital(match[2].trim()));
    const draft = result.find((d) => person(d.recipient) === name || words(d.recipient).some((word) => name.split(" ").includes(word)));
    if (!draft) {
      result.push({ recipient: capital(match[1].replace(/^(?:the|my|our) /i, "")), channel: /^\W*(?:\w+ )*?e-?mail\b/i.test(clause) ? "email" : "message", body });
      continue;
    }
    const said = words(draft.body);
    const points = content(body);
    if (points.length && points.filter((word) => near(word, said)).length < points.length / 3) draft.body = `${sentence(draft.body)} ${body}`;
  }
  return result;
}

const ASKED = new RegExp(`${LEAD}(?=${QUESTION.source})`, "i");
const overlaps = (clause, texts) => {
  const about = content(clause).filter((word) => !/^(?:what|who|when|where|which|how|why|does|do|did|mean|can|will|there|s)$/.test(word));
  return !about.length || about.some((word) => texts.some((text) => words(text).includes(word)));
};

// Questions the model passed over, such as "What does MRR mean?".
export function missedQuestions(input, found) {
  return clauses(input).filter((clause) => !TELL.test(clause) && ASKED.test(clause) && !overlaps(clause, found)).map((clause) => {
    const topic = clause.slice(clause.search(QUESTION)).replace(/[?.!]+$/, "");
    return { title: capital(topic), kind: /\b(?:weather|forecast)\b/i.test(topic) ? "weather" : "web", topic, from: "", place: "", when: "" };
  });
}

const EVENT = /^(?:(?:ok|okay|so|and|also|oh)[\s,]+)*(?:(?:my|the|our) )?(.+?) (?:is|are) (?:due )?((?:on |at |this |next |tomorrow|today|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b.*|due .+)$/i;

// "Mum's birthday is on March 3rd. Buy her flowers." dates the birthday, not the flowers.
export function borrowsDate(task, input) {
  const dated = clauses(input).filter((clause) => clause.toLowerCase().includes(task.due.toLowerCase()));
  return dated.length > 0 && dated.every((clause) => {
    const match = !TELL.test(clause) && EVENT.exec(clause.replace(/[.!]+$/, ""));
    return match && !/^(?:i|we|it|that|this)\b/i.test(match[1]) && !overlaps(match[1], [task.title]);
  });
}

// Appointments the model passed over: "Dentist for Leo is on January 12th at 9:30am."
export function missedEvents(input, found) {
  return clauses(input).filter((clause) => !TELL.test(clause) && !QUESTION.test(clause) && !/^(?:i|we|it|that|this|he|she|they)\b/i.test(clause)).flatMap((clause) => {
    const match = EVENT.exec(clause.replace(/[.!]+$/, ""));
    if (!match || match[2].split(" ").length > 8 || overlaps(match[1], found)) return [];
    return [{ event: capital(match[1]), when: match[2].replace(/^(?:due|on) /i, ""), iso_hint: null }];
  });
}
