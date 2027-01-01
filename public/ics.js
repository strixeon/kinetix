// Reads a clock time out of phrases like "Friday at 3pm", "15:30" or "noon".
export function parseTime(when) {
  const text = when.toLowerCase();
  if (/\bnoon\b/.test(text)) return { h: 12, m: 0 };
  const twelve = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\b/.exec(text);
  if (twelve) return { h: (twelve[1] % 12) + (twelve[3] === "p" ? 12 : 0), m: Number(twelve[2] ?? 0) };
  const clock = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text);
  return clock ? { h: Number(clock[1]), m: Number(clock[2]) } : null;
}

const pad = (n) => String(n).padStart(2, "0");
const day = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const escape = (s) => s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

// RFC 5545 limits lines to 75 bytes; continuation lines start with a space.
function fold(line) {
  const encoder = new TextEncoder();
  let out = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 74) { out += "\r\n "; size = 1; }
    out += char;
    size += bytes;
  }
  return out;
}

// All-day unless `when` has a time, in which case one hour, in the calendar's own zone.
export function toIcs({ event, when, iso_hint }, now = new Date(), uid = crypto.randomUUID()) {
  const [y, mo, d] = iso_hint.split("-").map(Number);
  const time = parseTime(when);
  const start = new Date(y, mo - 1, d, time?.h ?? 0, time?.m ?? 0);
  const end = time ? new Date(y, mo - 1, d, time.h + 1, time.m) : new Date(y, mo - 1, d + 1);
  const stamp = (x) => (time ? `:${day(x)}T${pad(x.getHours())}${pad(x.getMinutes())}00` : `;VALUE=DATE:${day(x)}`);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kinetix//EN", "BEGIN:VEVENT",
    `UID:${uid}@kinetix.local`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, "")}`,
    `DTSTART${stamp(start)}`, `DTEND${stamp(end)}`,
    `SUMMARY:${escape(event)}`, `DESCRIPTION:${escape(when)}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}
