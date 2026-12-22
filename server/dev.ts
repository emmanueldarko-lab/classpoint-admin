import http from "node:http";
import { handleRequest } from "./app.js";
import { env } from "./env.js";

const port = Number(process.env.PORT || 3001);

function toWebRequest(req: http.IncomingMessage): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
    else headers.append(key, value);
  }
  const url = `http://localhost:${port}${req.url || "/"}`;
  const method = (req.method || "GET").toUpperCase();
  const body = ["GET", "HEAD"].includes(method) ? undefined : req;
  return new Request(url, {
    method,
    headers,
    body: body as BodyInit | undefined,
    ...(body ? { duplex: "half" } : {}),
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const response = await handleRequest(toWebRequest(req));
    const headers = new Headers(response.headers);
    const setCookies = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() || [];
    headers.delete("set-cookie");
    for (const cookie of setCookies) res.appendHeader("set-cookie", cookie);
    headers.forEach((value, key) => res.setHeader(key, value));
    res.statusCode = response.status;
    const buffer = Buffer.from(await response.arrayBuffer());
    res.end(buffer);
  } catch (error) {
    console.error("[classpoint dev] request failed", error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ok: false, error: { message: "Local API error" } }));
  }
});

server.listen(port, () => {
  console.log(`CLASSPOINT API listening on http://localhost:${port}`);
  console.log(`APP_URL: ${env.appUrl}`);
});
