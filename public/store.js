const KEY = "kinetix.captures";
const HOME = "kinetix.home";
const LIMIT = 100;

// Where "near me" is: { name, area, lat, lon }, or null.
export function loadHome() {
  try {
    return JSON.parse(localStorage.getItem(HOME));
  } catch {
    return null;
  }
}

export function saveHome(home) {
  try {
    localStorage.setItem(HOME, JSON.stringify(home));
  } catch { /* it is asked again next time */ }
}

export function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

// Returns false if the browser refused to store it.
function write(captures) {
  try {
    localStorage.setItem(KEY, JSON.stringify(captures.slice(0, LIMIT)));
    return true;
  } catch {
    return false;
  }
}

export function save(capture) {
  const captures = load();
  const at = captures.findIndex((c) => c.id === capture.id);
  if (at >= 0) captures[at] = capture;
  else captures.unshift(capture);
  return write(captures);
}

export const remove = (id) => write(load().filter((c) => c.id !== id));
