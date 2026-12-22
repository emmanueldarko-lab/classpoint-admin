import { prisma } from "../db.js";
import { requireUser, requireRole, isAdminRole } from "../auth.js";
import { assertCourseAdmin, accessibleCourseIds } from "../rbac.js";
import { audit } from "../audit.js";
import { ApiError, ok } from "../responses.js";
import { parse, readJson, schemas } from "../validation.js";
import { query } from "../request.js";
import {
  lecturesForCoursesDate,
  lecturesForStudentDate,
  lecturesForAllCoursesDate,
  resolveLecturesForDate,
  formatDateOnly,
} from "../timetable.js";

function idAt(path: string, index: number) {
  return path.split("/").filter(Boolean)[index] || "";
}

async function enrich(lectures: Awaited<ReturnType<typeof resolveLecturesForDate>>) {
  const courseIds = [...new Set(lectures.map((l) => l.courseId))];
  const classroomIds = [...new Set(lectures.map((l) => l.classroomId))];
  const [courses, classrooms] = await Promise.all([
    prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, courseCode: true, courseTitle: true } }),
    prisma.classroom.findMany({ where: { id: { in: classroomIds } }, select: { id: true, name: true, building: true } }),
  ]);
  const courseMap = new Map(courses.map((c) => [c.id, c]));
  const roomMap = new Map(classrooms.map((c) => [c.id, c]));
  return lectures.map((l) => ({
    ...l,
    date: formatDateOnly(l.date),
    course: courseMap.get(l.courseId) ?? null,
    classroom: roomMap.get(l.classroomId) ?? null,
  }));
}

export async function handleScheduleRoutes(request: Request, path: string, method: string) {
  if (path === "/api/schedules/today" && method === "GET") {
    const user = await requireUser(request);
    const date = query(request).get("date") || formatDateOnly(new Date());
    let lectures;
    if (user.role === "STUDENT") {
      lectures = await lecturesForStudentDate(user.id, date);
    } else {
      // Teaching staff can take attendance for any course they select, so the
      // lecture picker must include every course (not just assigned ones).
      lectures = await lecturesForAllCoursesDate(date);
    }
    return ok(await enrich(lectures));
  }

  if (path === "/api/schedules" && method === "GET") {
    const user = await requireUser(request);
    const courseId = query(request).get("courseId");
    if (!courseId) throw new ApiError(400, "courseId is required.", "MISSING_COURSE");
    const ids = user.role === "STUDENT" ? await accessibleCourseIds(user) : null;
    if (ids && !ids.includes(courseId)) throw new ApiError(403, "You cannot view this timetable.", "COURSE_FORBIDDEN");
    const schedules = await prisma.lectureSchedule.findMany({
      where: { courseId },
      include: { classroom: true },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    });
    return ok(schedules);
  }

  if (path === "/api/schedules" && method === "POST") {
    const user = await requireRole(request, "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN");
    const body = parse(schemas.schedule, await readJson(request));
    await assertCourseAdmin(user, body.courseId);
    const schedule = await prisma.lectureSchedule.create({
      data: {
        ...body,
        effectiveStartDate: new Date(`${body.effectiveStartDate}T00:00:00.000Z`),
        effectiveEndDate: new Date(`${body.effectiveEndDate}T00:00:00.000Z`),
      },
    });
    await audit(user.id, "SCHEDULE_CREATED", "schedule", schedule.id, body);
    return ok(schedule, 201);
  }

  if (path.startsWith("/api/schedules/") && (method === "PUT" || method === "DELETE")) {
    const user = await requireRole(request, "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN");
    const id = idAt(path, 2);
    const existing = await prisma.lectureSchedule.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Schedule not found.", "NOT_FOUND");
    await assertCourseAdmin(user, existing.courseId);
    if (method === "PUT") {
      const body = parse(schemas.schedule, await readJson(request));
      await assertCourseAdmin(user, body.courseId);
      const schedule = await prisma.lectureSchedule.update({
        where: { id },
        data: {
          ...body,
          effectiveStartDate: new Date(`${body.effectiveStartDate}T00:00:00.000Z`),
          effectiveEndDate: new Date(`${body.effectiveEndDate}T00:00:00.000Z`),
        },
      });
      await audit(user.id, "SCHEDULE_UPDATED", "schedule", id, body);
      return ok(schedule);
    }
    await prisma.lectureSchedule.delete({ where: { id } });
    await audit(user.id, "SCHEDULE_DELETED", "schedule", id);
    return ok({ removed: true });
  }

  if (path === "/api/schedule-exceptions" && method === "POST") {
    const user = await requireRole(request, "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN");
    const body = parse(schemas.scheduleException, await readJson(request));
    const schedule = await prisma.lectureSchedule.findUnique({ where: { id: body.scheduleId } });
    if (!schedule) throw new ApiError(404, "Schedule not found.", "NOT_FOUND");
    await assertCourseAdmin(user, schedule.courseId);
    const exception = await prisma.scheduleException.upsert({
      where: {
        scheduleId_exceptionDate: {
          scheduleId: body.scheduleId,
          exceptionDate: new Date(`${body.exceptionDate}T00:00:00.000Z`),
        },
      },
      create: {
        ...body,
        exceptionDate: new Date(`${body.exceptionDate}T00:00:00.000Z`),
        replacementClassroomId: body.replacementClassroomId || null,
      },
      update: {
        exceptionType: body.exceptionType,
        replacementStartTime: body.replacementStartTime || null,
        replacementEndTime: body.replacementEndTime || null,
        replacementClassroomId: body.replacementClassroomId || null,
        reason: body.reason || null,
      },
    });
    await audit(user.id, "SCHEDULE_EXCEPTION_SET", "schedule", body.scheduleId, body);
    if (body.exceptionType === "CANCELLED") {
      await prisma.attendanceSession.updateMany({
        where: {
          scheduleId: body.scheduleId,
          sessionDate: new Date(`${body.exceptionDate}T00:00:00.000Z`),
          status: "ACTIVE",
        },
        data: { status: "CANCELLED", closedAt: new Date() },
      });
    }
    return ok(exception, 201);
  }

  if (path === "/api/schedule-exceptions" && method === "GET") {
    const user = await requireUser(request);
    const courseId = query(request).get("courseId");
    if (!courseId) throw new ApiError(400, "courseId is required.", "MISSING_COURSE");
    const ids = user.role === "STUDENT" ? await accessibleCourseIds(user) : null;
    if (ids && !ids.includes(courseId)) throw new ApiError(403, "You cannot view this timetable.", "COURSE_FORBIDDEN");
    const exceptions = await prisma.scheduleException.findMany({
      where: { schedule: { courseId } },
      include: { schedule: true, replacementClassroom: true },
      orderBy: { exceptionDate: "desc" },
    });
    return ok(exceptions);
  }

  return null;
}
