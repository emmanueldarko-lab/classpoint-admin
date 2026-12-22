import { prisma } from "./db.js";
import { ApiError } from "./responses.js";

export async function enforceRateLimit(
  scope: string,
  identifier: string,
  limit: number,
  windowMs: number,
) {
  const key = `${scope}:${identifier}`;
  const now = new Date();
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const expiresAt = new Date(now.getTime() + windowMs);

  const row = await prisma.rateLimit.upsert({
    where: { key },
    create: { key, count: 1, windowStart, expiresAt },
    update: {},
  });

  let count = row.count;
  if (row.windowStart < windowStart) {
    const fresh = await prisma.rateLimit.update({
      where: { key },
      data: { count: 1, windowStart, expiresAt },
    });
    count = fresh.count;
  } else {
    const updated = await prisma.rateLimit.update({
      where: { key },
      data: { count: { increment: 1 }, expiresAt },
    });
    count = updated.count;
  }

  if (count > limit) {
    throw new ApiError(429, "Too many attempts. Please try again shortly.", "RATE_LIMITED");
  }
}
