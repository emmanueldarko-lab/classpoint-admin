import { prisma } from "../db.js";
import { requireRole, requireUser, isAdminRole } from "../auth.js";
import { assertCanTakeAttendance, assertCourseAdmin, accessibleCourseIds } from "../rbac.js";
import { audit } from "../audit.js";
import { assertAccuracy, assertCoordinatePair, getGpsAccuracyThreshold } from "../geo.js";
import { notifyCourseAdmins, notifyCourseStudents } from "../notifications.js";
import { finaliseSession } from "../finalise.js";
import { resolveLecturesForDate, formatDateOnly } from "../timetable.js";
import { ApiError, ok } from "../responses.js";
import { parse, readJson, schemas } from "../validation.js";
import { query } from "../request.js";
import { MESSAGES, SESSION_STATUS } from "../../shared/constants.js";

function idAt(path: string, index: number) {
  return path.split("/").filter(Boolean)[index] || "";
}

async function ensureSyntheticSession(courseId: string, date: string, userId: string, status: string) {
  const day = new Date(`${date}T00:00:00.000Z`);
  const existing = await prisma.attendanceSession.findFirst({
    where: { courseId, sessionDate: day, status, activatedBy: userId },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return existing;
  return prisma.attendanceSession.create({
    data: {
      courseId,
      activatedBy: userId,
      classroomId: (await prisma.classroom.findFirst({ where: { name: "Administrative resolution" } }))?.id ||
        (await prisma.classroom.create({
          data: {
            name: "Administrative resolution",
            building: "N/A",
            latitude: 0,
            longitude: 0,
            geofenceRadius: 0,
          },
        })).id,
      latitude: 0,
      longitude: 0,
      gpsAccuracy: 0,
      geofenceRadius: 0,
      durationMinutes: 0,
      sessionDate: day,
      startTime: day,
      expiryTime: day,
      closedAt: day,
      status,
      finalisedAt: new Date(),
    },
  });
}

export async function handleSessionRoutes(request: Request, path: string, method: string) {
  if (path === "/api/attendance-sessions/activate" && method === "POST") {
    const user = await requireRole(request, "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN");
    const body = parse(schemas.activateSession, await readJson(request));
    // Any teaching staff member may open a session for any selected course.
    assertCanTakeAttendance(user);
    assertCoordinatePair(body.latitude, body.longitude);
    const threshold = await getGpsAccuracyThreshold();
    if (!assertAccuracy(body.gpsAccuracy, threshold)) {
      throw new ApiError(
        422,
        `Your location reading has an accuracy of ${body.gpsAccuracy.toFixed(1)} m, but the maximum allowed is ${threshold.toFixed(1)} m. ${MESSAGES.inaccurate}`,
        "GPS_ACCURACY_LOW",
      );
    }

    const date = body.sessionDate || formatDateOnly(new Date());
    let scheduleId: string | null = null;
    if (body.scheduleId) {
      const lectures = await resolveLecturesForDate(body.courseId, date);
      const lecture = lectures.find((l) => l.scheduleId === body.scheduleId);
      if (!lecture) throw new ApiError(404, "No scheduled lecture was found for that date.", "LECTURE_NOT_FOUND");
      if (lecture.cancelled) {
        throw new ApiError(409, "This lecture is cancelled and cannot have attendance activated.", "LECTURE_CANCELLED");
      }
      if (body.classroomId !== lecture.classroomId) {
        throw new ApiError(400, "The selected classroom does not match this scheduled lecture.", "CLASSROOM_MISMATCH");
      }
      scheduleId = lecture.scheduleId;
    } else {
      // Ad-hoc session: the representative may open attendance for any course
      // on any date without a timetable entry. The classroom must still exist.
      const room = await prisma.classroom.findUnique({ where: { id: body.classroomId } });
      if (!room) throw new ApiError(404, "Classroom not found.", "CLASSROOM_NOT_FOUND");
    }

    const existing = await prisma.attendanceSession.findFirst({
      where: { courseId: body.courseId, sessionDate: new Date(`${date}T00:00:00.000Z`), status: SESSION_STATUS.ACTIVE },
    });
    if (existing) throw new ApiError(409, "An attendance session is already active for this lecture.", "SESSION_ALREADY_ACTIVE");

    const startTime = new Date();
    const expiryTime = new Date(startTime.getTime() + body.durationMinutes * 60 * 1000);
    const session = await prisma.attendanceSession.create({
      data: {
        courseId: body.courseId,
        scheduleId,
        activatedBy: user.id,
        classroomId: body.classroomId,
        latitude: body.latitude,
        longitude: body.longitude,
        gpsAccuracy: body.gpsAccuracy,
        geofenceRadius: (await prisma.classroom.findUnique({ where: { id: body.classroomId } }))?.geofenceRadius ?? 5.15,
        durationMinutes: body.durationMinutes,
        sessionDate: new Date(`${date}T00:00:00.000Z`),
        startTime,
        expiryTime,
        status: SESSION_STATUS.ACTIVE,
      },
    });
    await prisma.attendanceLiveCount.create({ data: { sessionId: session.id, presentCount: 0 } });
    const course = await prisma.course.findUnique({ where: { id: body.courseId }, select: { courseCode: true, courseTitle: true } });
    await audit(user.id, "SESSION_ACTIVATED", "attendance_session", session.id, {
      courseId: body.courseId,
      durationMinutes: body.durationMinutes,
      accuracy: body.gpsAccuracy,
    });
    await notifyCourseStudents(
      body.courseId,
      "Attendance is now active",
      `${course?.courseCode ?? "Your course"} attendance is open. Mark your attendance from your dashboard.`,
      "INFO",
      session.id,
    );
    await notifyCourseAdmins(
      body.courseId,
      "Attendance activated",
      `${course?.courseCode ?? "Course"} session activated and will expire at ${expiryTime.toISOString()}.`,
      "INFO",
      session.id,
    );
    return ok(session, 201);
  }

  if (path === "/api/attendance-sessions/active" && method === "GET") {
    const user = await requireUser(request);
    const courseId = query(request).get("courseId");
    // Students see sessions for courses they are enrolled in; teaching staff
    // see every active session so they can run or monitor any selected course.
    const ids = user.role === "STUDENT" ? await accessibleCourseIds(user) : null;
    const where = {
      status: SESSION_STATUS.ACTIVE,
      expiryTime: { gt: new Date() },
      ...(courseId ? { courseId } : {}),
      ...(ids ? { courseId: { in: ids } } : {}),
    };
    const sessions = await prisma.attendanceSession.findMany({
      where,
      include: {
        course: { select: { id: true, courseCode: true, courseTitle: true } },
        classroom: { select: { id: true, name: true, building: true } },
        _count: { select: { records: true } },
      },
      orderBy: { startTime: "desc" },
    });
    return ok(sessions);
  }

  if (path === "/api/attendance-sessions/resolve-unactivated" && method === "POST") {
    const user = await requireRole(request, "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN");
    const body = parse(schemas.resolveUnactivated, await readJson(request));
    await assertCourseAdmin(user, body.courseId);
    const status = body.resolution === "CANCELLED" ? SESSION_STATUS.CANCELLED : SESSION_STATUS.EXPIRED;
    const session = await ensureSyntheticSession(body.courseId, body.date, user.id, status);
    const enrolments = await prisma.courseEnrolment.findMany({
      where: { courseId: body.courseId, enrolmentStatus: "ACTIVE" },
      select: { studentId: true },
    });
    let created = 0;
    for (const e of enrolments) {
      const existing = await prisma.attendanceRecord.findUnique({
        where: { sessionId_studentId: { sessionId: session.id, studentId: e.studentId } },
      });
      if (!existing) {
        await prisma.attendanceRecord.create({
          data: {
            sessionId: session.id,
            courseId: body.courseId,
            studentId: e.studentId,
            attendanceDate: new Date(`${body.date}T00:00:00.000Z`),
            status: body.resolution === "CANCELLED" ? "CANCELLED" : "ABSENT",
            source: "MANUAL_RESOLUTION",
            correctionReason: body.reason || null,
            finalisedAt: new Date(),
          },
        });
        created += 1;
      }
    }
    await audit(user.id, "UNACTIVATED_LECTURE_RESOLVED", "attendance_session", session.id, body);
    return ok({ sessionId: session.id, created, resolution: body.resolution });
  }

  if (path.startsWith("/api/attendance-sessions/") && method === "GET") {
    const user = await requireUser(request);
    const id = idAt(path, 2);
    const session = await prisma.attendanceSession.findUnique({
      where: { id },
      include: {
        course: true,
        classroom: true,
        _count: { select: { records: true } },
        records: user.role === "STUDENT"
          ? { where: { studentId: user.id }, select: { status: true, markedAt: true } }
          : { select: { id: true, status: true, studentId: true, markedAt: true } },
      },
    });
    if (!session) throw new ApiError(404, "Session not found.", "NOT_FOUND");
    const ids = await accessibleCourseIds(user);
    if (ids && !ids.includes(session.courseId)) throw new ApiError(403, "You cannot view this session.", "FORBIDDEN");
    return ok(session);
  }

  if (/^\/api\/attendance-sessions\/[^/]+\/close$/.test(path) && method === "POST") {
    const user = await requireRole(request, "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN");
    const id = idAt(path, 2);
    const session = await prisma.attendanceSession.findUnique({ where: { id } });
    if (!session) throw new ApiError(404, "Session not found.", "NOT_FOUND");
    assertCanTakeAttendance(user);
    await prisma.attendanceSession.update({
      where: { id },
      data: { status: SESSION_STATUS.CLOSED, closedAt: new Date() },
    });
    await audit(user.id, "SESSION_CLOSED", "attendance_session", id);
    const result = await finaliseSession(id);
    return ok(result);
  }

  if (path === "/api/attendance/manual-record" && method === "POST") {
    const user = await requireRole(request, "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN");
    const body = parse(schemas.manualRecord, await readJson(request));
    await assertCourseAdmin(user, body.courseId);
    const session = await ensureSyntheticSession(body.courseId, body.date, user.id, "EXPIRED");
    const record = await prisma.attendanceRecord.upsert({
      where: { sessionId_studentId: { sessionId: session.id, studentId: body.studentId } },
      create: {
        sessionId: session.id,
        courseId: body.courseId,
        studentId: body.studentId,
        attendanceDate: new Date(`${body.date}T00:00:00.000Z`),
        status: body.status,
        source: "MANUAL_CORRECTION",
        correctionReason: body.reason,
        finalisedAt: new Date(),
      },
      update: {
        status: body.status,
        source: "MANUAL_CORRECTION",
        correctionReason: body.reason,
        finalisedAt: new Date(),
      },
    });
    await audit(user.id, "MANUAL_ATTENDANCE_RECORD", "attendance_record", record.id, body);
    return ok(record);
  }

  return null;
}
