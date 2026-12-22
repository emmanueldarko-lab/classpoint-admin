export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = "API_ERROR", details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  const h = new Headers(headers);
  h.set("content-type", "application/json; charset=utf-8");
  h.set("cache-control", "no-store");
  h.set("x-content-type-options", "nosniff");
  return new Response(JSON.stringify(data), { status, headers: h });
}

export function ok(data: unknown, status = 200) {
  return json({ ok: true, data }, status);
}

export function fail(message: string, status = 400, code = "BAD_REQUEST", details?: unknown) {
  return json({ ok: false, error: { message, code, details } }, status);
}

export function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return fail(error.message, error.status, error.code, error.details);
  }
  console.error("[classpoint] unhandled error", error);
  return fail("An unexpected error occurred. Please try again.", 500, "INTERNAL_ERROR");
}

export function readDetails(error: unknown) {
  if (error instanceof ApiError) return error.details;
  return undefined;
}
