// Small models are unreliable at date arithmetic, so spoken dates are resolved
// here and the model's own guess is only used when nothing below matches.

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NUMBERS = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

export function isoDate(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

export function realDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!match) return null;
  return isoDate(new Date(+match[1], match[2] - 1, +match[3])) === iso ? iso : null;
}

export function resolveDate(when, hint, now = new Date()) {
  const text = when.toLowerCase();
  const inDays = (n) => isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));

  const literal = realDate(/\d{4}-\d{2}-\d{2}/.exec(text)?.[0]);
  if (literal) return literal;

  if (/\bday after tomorrow\b/.test(text)) return inDays(2);
  if (/\btomorrow\b/.test(text)) return inDays(1);
  if (/\b(today|tonight|this (morning|afternoon|evening))\b/.test(text)) return inDays(0);

  const span = /\bin (\d+|[a-z]+) (day|week)s?\b/.exec(text);
  const count = span && (Number(span[1]) || NUMBERS[span[1]]);
  if (count) return inDays(count * (span[2] === "week" ? 7 : 1));

  const monthFirst = new RegExp(`\\b${MONTH}\\.? (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(text);
  const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH}\\b`).exec(text);
  if (monthFirst || dayFirst) {
    const month = MONTHS.indexOf((monthFirst ? monthFirst[1] : dayFirst[2]).slice(0, 3));
    const day = Number(monthFirst ? monthFirst[2] : dayFirst[1]);
    const statedYear = Number(/\b(20\d{2})\b/.exec(text)?.[1]);
    let date = new Date(statedYear || now.getFullYear(), month, day);
    if (!statedYear && isoDate(date) < isoDate(now)) date = new Date(now.getFullYear() + 1, month, day);
    return date.getMonth() === month ? isoDate(date) : null;
  }

  const weekday = DAYS.findIndex((day) => new RegExp(`\\b${day}\\b`).test(text));
  if (weekday >= 0) {
    // "Friday" is the next one to come. "Next Friday" is the one in the following
    // Monday-to-Sunday week.
    if (/\bnext\b/.test(text)) return inDays(7 - ((now.getDay() + 6) % 7) + ((weekday + 6) % 7));
    return inDays((weekday - now.getDay() + 7) % 7 || 7);
  }

  const guess = realDate(hint);
  return guess && guess >= isoDate(now) ? guess : null;
}
