// Cloudflare Pages always sends whole files. Safari only plays video that can be
// asked for in parts, so this answers those requests for demo.mp4. See _routes.json.
export default {
  async fetch(request, env) {
    const whole = await env.ASSETS.fetch(new Request(request.url, { method: "GET" }));
    if (!whole.ok) return whole;
    const headers = new Headers(whole.headers);
    headers.set("accept-ranges", "bytes");
    const bytes = await whole.arrayBuffer();
    const size = bytes.byteLength;
    const send = (body, status) => {
      headers.set("content-length", String(body.byteLength));
      return new Response(request.method === "HEAD" ? null : body, { status, headers });
    };

    const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "") ?? [];
    if (!from && !to) return send(bytes, 200);
    const start = from ? Number(from) : Math.max(0, size - Number(to));
    const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
    if (start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    headers.set("content-range", `bytes ${start}-${end}/${size}`);
    return send(bytes.slice(start, end + 1), 206);
  },
};
