import { prisma } from "../db.js";
import { requireUser, isAdminRole } from "../auth.js";
import { accessibleCourseIds } from "../rbac.js";
import { lecturesForCoursesDate, formatDateOnly } from "../timetable.js";
import { ApiError, ok } from "../responses.js";
import { parse, readJson, schemas } from "../validation.js";
import { ATTENDANCE_STATUS, COUNTED_STATUSES, SESSION_STATUS } from "../../shared/constants.js";

function idAt(path: string, index: number) {
  return path.split("/").filter(Boolean)[index] || "";
}

export async function handleAdminRoutes(request: Request, path: string, method: string) {
  if (path === "/api/admin/overview" && method === "GET") {
    const user = await requireUser(request);
    const accessible = await accessibleCourseIds(user);
    const courseIds = accessible ?? (await prisma.course.findMany({ select: { id: true } })).map((c) => c.id);
    const today = formatDateOnly(new Date());
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const [lectures, activeSessions, enrolled, todayRecords, allRecords] = await Promise.all([
      lecturesForCoursesDate(courseIds, today),
      prisma.attendanceSession.count({
        where: { courseId: { in: courseIds }, status: SESSION_STATUS.ACTIVE, expiryTime: { gt: new Date() } },
      }),
      prisma.courseEnrolment.count({ where: { courseId: { in: courseIds }, enrolmentStatus: "ACTIVE" } }),
      prisma.attendanceRecord.findMany({
        where: { courseId: { in: courseIds }, attendanceDate: todayDate },
        select: { status: true },
      }),
      prisma.attendanceRecord.findMany({
        where: { courseId: { in: courseIds } },
        select: { status: true },
      }),
    ]);

    const presentToday = todayRecords.filter((r) => r.status === ATTENDANCE_STATUS.PRESENT).length;
    const absentToday = todayRecords.filter((r) => r.status === ATTENDANCE_STATUS.ABSENT).length;
    const counted = allRecords.filter((r) => (COUNTED_STATUSES as readonly string[]).includes(r.status)).length;
    const totalPresent = allRecords.filter((r) => r.status === ATTENDANCE_STATUS.PRESENT).length;

    return ok({
      role: user.role,
      totalCourses: courseIds.length,
      enrolledStudents: enrolled,
      todayLectures: lectures.length,
      activeSessions,
      presentToday,
      absentToday,
      averageAttendance: counted ? Number(((totalPresent / counted) * 100).toFixed(1)) : 0,
      lectures: lectures.map((l) => ({ ...l, date: formatDateOnly(l.date) })),
      institutionWide: isAdminRole(user.role),
    });
  }

  if (path === "/api/notifications" && method === "GET") {
    const user = await requireUser(request);
    return ok(await prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    }));
  }

  if (path === "/api/notifications/read-all" && method === "PUT") {
    const user = await requireUser(request);
    await prisma.notification.updateMany({ where: { userId: user.id, readStatus: false }, data: { readStatus: true } });
    return ok({ updated: true });
  }

  if (/^\/api\/notifications\/[^/]+\/read$/.test(path) && method === "PUT") {
    const user = await requireUser(request);
    const id = idAt(path, 2);
    const notification = await prisma.notification.findUnique({ where: { id } });
    if (!notification || notification.userId !== user.id) {
      throw new ApiError(404, "Notification not found.", "NOT_FOUND");
    }
    await prisma.notification.update({ where: { id }, data: { readStatus: true } });
    return ok({ id, readStatus: true });
  }

  if (path === "/api/profile" && method === "PUT") {
    const user = await requireUser(request);
    const body = parse(schemas.profileUpdate, await readJson(request));
    const updated = await prisma.user.update({ where: { id: user.id }, data: body });
    return ok({ id: updated.id, fullName: updated.fullName, programme: updated.programme, level: updated.level, academicYear: updated.academicYear });
  }

  return null;
}
