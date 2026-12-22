import { env } from "./env.js";
import { ApiError } from "./responses.js";

export function getClientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") || "local";
}

export function requestPath(request: Request) {
  const url = new URL(request.url);
  const rewritten = request.headers.get("x-vercel-rewrite-path");
  const path = rewritten || url.pathname;
  return path.replace(/\/+$/, "") || "/";
}

export function query(request: Request) {
  return new URL(request.url).searchParams;
}

export function assertSameOrigin(request: Request) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  if (!origin) return;
  const expected = env.appUrl.replace(/\/+$/, "");
  if (origin === expected || env.allowedOrigins.includes(origin)) return;

  // Local development uses two hostnames so the apps have separate cookies:
  // student.localhost:5173 and admin.localhost:5174. Accept any *.localhost
  // origin, but only outside production.
  if (!env.isProduction) {
    try {
      const host = new URL(origin).hostname;
      if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost")) return;
    } catch {
      // Ignore malformed origins and reject below.
    }
  }

  throw new ApiError(403, "The request origin was not accepted.", "BAD_ORIGIN");
}
