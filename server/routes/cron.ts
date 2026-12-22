import { env } from "../env.js";
import { finaliseExpiredSessions, notifyExpiringSessions } from "../finalise.js";
import { audit } from "../audit.js";
import { ApiError, ok } from "../responses.js";

function assertCronSecret(request: Request) {
  if (!env.cronSecret) {
    throw new ApiError(503, "CRON_SECRET is not configured.", "CRON_NOT_CONFIGURED");
  }
  const header = request.headers.get("authorization");
  if (header !== `Bearer ${env.cronSecret}`) {
    throw new ApiError(401, "Unauthorized cron request.", "UNAUTHORIZED");
  }
}

export async function handleCronRoutes(request: Request, path: string, method: string) {
  if (path === "/api/cron/finalise-expired-sessions" && (method === "GET" || method === "POST")) {
    assertCronSecret(request);
    const results = await finaliseExpiredSessions();
    const expiring = await notifyExpiringSessions();
    await audit(null, "CRON_FINALISE_EXPIRED", "attendance_session", null, {
      processed: results.length,
      absencesCreated: results.reduce((sum, r) => sum + r.created, 0),
      expiringSessionsNotified: expiring,
    });
    return ok({
      processed: results.length,
      absencesCreated: results.reduce((sum, r) => sum + r.created, 0),
      expiringSessionsNotified: expiring,
      results,
    });
  }
  return null;
}
