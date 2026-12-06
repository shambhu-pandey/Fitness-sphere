const response = (status, message) => new Response(message, {
  status,
  headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
});

export default {
  async fetch(request, env) {
    if (!env.RENDER_ORIGIN || !env.EDGE_ROUTER_TOKEN || env.EDGE_ROUTER_TOKEN.length < 32) {
      return response(503, "Fitness Sphere routing is not configured.");
    }

    let origin;
    try {
      origin = new URL(env.RENDER_ORIGIN);
      if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) return response(503, "Fitness Sphere origin is not configured securely.");
    } catch {
      return response(503, "Fitness Sphere origin is not configured securely.");
    }

    const incomingUrl = new URL(request.url);
    const upstreamUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, origin);
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("x-fs-original-host");
    headers.delete("x-fs-edge-token");
    headers.delete("x-forwarded-for");
    headers.delete("x-forwarded-host");
    headers.delete("x-forwarded-proto");
    headers.set("x-fs-original-host", incomingUrl.host);
    headers.set("x-fs-edge-token", env.EDGE_ROUTER_TOKEN);
    headers.set("x-forwarded-host", incomingUrl.host);
    headers.set("x-forwarded-proto", "https");
    const clientAddress = request.headers.get("cf-connecting-ip");
    if (clientAddress) headers.set("x-forwarded-for", clientAddress);

    const init = {
      method: request.method,
      headers,
      redirect: "manual",
      ...(request.method === "GET" || request.method === "HEAD" ? {} : { body: request.body }),
    };
    try {
      return await fetch(new Request(upstreamUrl, init));
    } catch {
      return response(502, "Fitness Sphere origin is temporarily unavailable.");
    }
  },
};
