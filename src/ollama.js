// Native /api/chat, not /v1: /v1 silently ignores `format`, while the native
// endpoint accepts a full JSON Schema there and enforces it while decoding.

// Yields { text, done, reason }. Throws if the model stalls or runs too long.
export async function* chat({ config, model, messages, format, maxTokens, signal }) {
  const abort = new AbortController();
  const stop = (message) => () => abort.abort(new Error(message));
  const total = setTimeout(stop("took too long"), config.totalTimeoutMs);
  let idle = setTimeout(stop("stopped responding"), config.idleTimeoutMs);
  const cancel = () => abort.abort(signal.reason);
  signal?.addEventListener("abort", cancel);
  if (signal?.aborted) cancel();

  try {
    const res = await fetch(`${config.ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: abort.signal,
      body: JSON.stringify({
        model,
        messages,
        format,
        stream: true,
        keep_alive: config.keepAlive,
        // Gemma 4 can think first, which costs seconds. Gemma 3 has no such option.
        ...(model.startsWith("gemma4") && { think: false }),
        options: { temperature: 0, num_predict: maxTokens },
      }),
    });
    if (!res.ok) throw new Error(res.status === 404 ? "model not installed" : `ollama returned ${res.status}`);

    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of res.body) {
      clearTimeout(idle);
      idle = setTimeout(stop("stopped responding"), config.idleTimeoutMs);
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const part = JSON.parse(line);
        if (part.error) throw new Error(part.error);
        yield { text: part.message?.content ?? "", done: part.done, reason: part.done_reason };
      }
    }
  } finally {
    clearTimeout(total);
    clearTimeout(idle);
    signal?.removeEventListener("abort", cancel);
    abort.abort(); // stops generation if the consumer left early
  }
}

export async function listModels(config) {
  const res = await fetch(`${config.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(1500) });
  if (!res.ok) throw new Error(`ollama returned ${res.status}`);
  return (await res.json()).models.map((m) => m.name);
}

// What is in memory now: [{ name, size }].
export async function listLoaded(config) {
  const res = await fetch(`${config.ollamaUrl}/api/ps`, { signal: AbortSignal.timeout(1500) });
  if (!res.ok) throw new Error(`ollama returned ${res.status}`);
  return (await res.json()).models.map((m) => ({ name: m.name, size: m.size }));
}

// Loads a model without asking it anything. Only one at a time: a 12B and a 4B do not
// reliably fit in memory together on 16 GB.
export async function load(config, model) {
  const res = await fetch(`${config.ollamaUrl}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(180_000), // from a slow disk
    body: JSON.stringify({ model, keep_alive: config.keepAlive }),
  });
  const { error } = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(error ?? `ollama returned ${res.status}`);
}
