import { prisma } from "./db.js";

export async function audit(
  actorId: string | null,
  action: string,
  resourceType: string,
  resourceId?: string | null,
  details?: unknown,
) {
  await prisma.auditLog.create({
    data: {
      actorId,
      action,
      resourceType,
      resourceId: resourceId ?? null,
      details: details === undefined ? null : JSON.stringify(details),
    },
  });
}
