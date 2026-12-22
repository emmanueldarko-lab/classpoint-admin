import { prisma } from "../db.js";
import { requireRole, requireUser, isAdminRole } from "../auth.js";
import { assertCourseAdmin, accessibleCourseIds } from "../rbac.js";
import { audit } from "../audit.js";
import { notify } from "../notifications.js";
import { ApiError, ok } from "../responses.js";
import { parse, readJson, schemas } from "../validation.js";
import { query } from "../request.js";

function idAt(path: string, index: number) {
  return path.split("/").filter(Boolean)[index] || "";
}

export async function handleCorrectionRoutes(request: Request, path: string, method: string) {
  if (path === "/api/corrections" && method === "POST") {
    const user = await requireRole(request, "STUDENT");
    const body = parse(schemas.correction, await readJson(request));
    const record = await prisma.attendanceRecord.findUnique({
      where: { id: body.attendanceRecordId },
      include: { course: true },
    });
    if (!record || record.studentId !== user.id) {
      throw new ApiError(404, "Attendance record not found.", "NOT_FOUND");
    }
    if (Date.now() - record.attendanceDate.getTime() > 14 * 86_400_000) {
      throw new ApiError(409, "Correction requests are only accepted within 14 days of the lecture.", "TOO_LATE");
    }
    const pending = await prisma.attendanceCorrectionRequest.findFirst({
      where: { attendanceRecordId: record.id, status: "PENDING" },
    });
    if (pending) throw new ApiError(409, "A correction request is already pending for this record.", "ALREADY_PENDING");

    const correction = await prisma.attendanceCorrectionRequest.create({
      data: {
        studentId: user.id,
        attendanceRecordId: record.id,
        requestedStatus: body.requestedStatus,
        reason: body.reason,
      },
    });
    await audit(user.id, "CORRECTION_REQUESTED", "correction_request", correction.id, body);
    await notify(user.id, "Correction request submitted", `Your request for ${record.course.courseCode} is pending review.`, "INFO", correction.id);
    return ok(correction, 201);
  }

  if (path === "/api/corrections" && method === "GET") {
    const user = await requireUser(request);
    const status = query(request).get("status") || undefined;
    if (user.role === "STUDENT") {
      return ok(await prisma.attendanceCorrectionRequest.findMany({
        where: { studentId: user.id, ...(status ? { status } : {}) },
        include: {
          attendanceRecord: { include: { course: true } },
          reviewer: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: "desc" },
      }));
    }
    const ids = await accessibleCourseIds(user);
    const where = {
      attendanceRecord: { courseId: { in: ids ?? (await prisma.course.findMany({ select: { id: true } })).map((c) => c.id) } },
      ...(status ? { status } : {}),
    };
    return ok(await prisma.attendanceCorrectionRequest.findMany({
      where,
      include: {
        student: { select: { id: true, fullName: true, studentId: true } },
        attendanceRecord: { include: { course: true } },
        reviewer: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
    }));
  }

  if (/^\/api\/corrections\/[^/]+\/review$/.test(path) && method === "PUT") {
    const user = await requireRole(request, "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN");
    const id = idAt(path, 2);
    const body = parse(schemas.correctionReview, await readJson(request));
    const correction = await prisma.attendanceCorrectionRequest.findUnique({
      where: { id },
      include: { attendanceRecord: true },
    });
    if (!correction) throw new ApiError(404, "Correction request not found.", "NOT_FOUND");
    if (!isAdminRole(user.role)) await assertCourseAdmin(user, correction.attendanceRecord.courseId);
    if (correction.status !== "PENDING") throw new ApiError(409, "This request has already been reviewed.", "ALREADY_REVIEWED");

    await prisma.$transaction(async (tx) => {
      await tx.attendanceCorrectionRequest.update({
        where: { id },
        data: { status: body.decision, reviewedBy: user.id, reviewedAt: new Date() },
      });
      if (body.decision === "APPROVED") {
        await tx.attendanceRecord.update({
          where: { id: correction.attendanceRecordId },
          data: {
            status: correction.requestedStatus,
            correctionReason: body.note || "Approved correction request",
            source: "APPROVED_CORRECTION",
          },
        });
      }
    });
    await audit(user.id, "CORRECTION_REVIEWED", "correction_request", id, body);
    await notify(
      correction.studentId,
      body.decision === "APPROVED" ? "Correction approved" : "Correction rejected",
      body.note || `Your attendance correction request was ${body.decision.toLowerCase()}.`,
      body.decision === "APPROVED" ? "SUCCESS" : "WARNING",
      id,
    );
    return ok({ id, status: body.decision });
  }

  return null;
}
