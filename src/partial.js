// Given a prefix of streamed JSON shaped like {"a":[{...}],"b":[{...}]}, returns
// the object holding every item that is already complete, or null if none is.
export function completeItems(text) {
  let depth = 0;
  let inString = false;
  let end = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (c === "}" && depth === 2) end = i + 1;
    }
  }
  if (!end) return null;
  try {
    return JSON.parse(`${text.slice(0, end)}]}`);
  } catch {
    return null;
  }
}
