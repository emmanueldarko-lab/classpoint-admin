import { prisma } from "../db.js";
import { requireUser, isAdminRole } from "../auth.js";
import { accessibleCourseIds, assertCourseAdmin } from "../rbac.js";
import { buildCsv, buildPdf, buildXlsx, type ReportColumn } from "../exports.js";
import { formatDateOnly } from "../timetable.js";
import { ApiError, ok } from "../responses.js";
import { query } from "../request.js";
import { ATTENDANCE_STATUS, COUNTED_STATUSES } from "../../shared/constants.js";

const CODE: Record<string, string> = {
  PRESENT: "P",
  ABSENT: "A",
  EXCUSED: "E",
  CANCELLED: "C",
};

function download(bytes: Uint8Array, filename: string, contentType: string) {
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}

export async function handleReportRoutes(request: Request, path: string, method: string) {
  if (path === "/api/reports/attendance" && method === "GET") {
    const user = await requireUser(request);
    const q = query(request);
    const courseId = q.get("courseId");
    if (!courseId) throw new ApiError(400, "courseId is required.", "MISSING_COURSE");
    if (!isAdminRole(user.role)) await assertCourseAdmin(user, courseId);

    const to = q.get("to") || formatDateOnly(new Date());
    const from = q.get("from") || formatDateOnly(new Date(Date.now() - 90 * 86_400_000));
    const status = q.get("status");
    const search = (q.get("search") || "").toLowerCase();
    const sortBy = q.get("sortBy") || "name";
    const page = Math.max(1, Number(q.get("page") || 1));
    const pageSize = Math.min(200, Math.max(5, Number(q.get("pageSize") || 25)));
    const format = q.get("format") || "json";

    const [enrolments, records, course] = await Promise.all([
      prisma.courseEnrolment.findMany({
        where: { courseId, enrolmentStatus: "ACTIVE" },
        include: { student: { select: { id: true, fullName: true, studentId: true, email: true } } },
      }),
      prisma.attendanceRecord.findMany({
        where: {
          courseId,
          attendanceDate: {
            gte: new Date(`${from}T00:00:00.000Z`),
            lte: new Date(`${to}T23:59:59.999Z`),
          },
          ...(status ? { status } : {}),
        },
      }),
      prisma.course.findUnique({ where: { id: courseId }, select: { courseCode: true, courseTitle: true } }),
    ]);

    const dates = [...new Set(records.map((r) => formatDateOnly(r.attendanceDate)))].sort();
    const recordMap = new Map(records.map((r) => [`${r.studentId}|${formatDateOnly(r.attendanceDate)}`, r.status]));
    const studentRecords = new Map<string, typeof records>();
    for (const r of records) {
      const list = studentRecords.get(r.studentId) || [];
      list.push(r);
      studentRecords.set(r.studentId, list);
    }

    let rows = enrolments
      .filter((e) => !search || `${e.student.studentId} ${e.student.fullName}`.toLowerCase().includes(search))
      .map((e) => {
        const list = studentRecords.get(e.studentId) || [];
        const counted = list.filter((r) => (COUNTED_STATUSES as readonly string[]).includes(r.status)).length;
        const present = list.filter((r) => r.status === ATTENDANCE_STATUS.PRESENT).length;
        const row: Record<string, unknown> = {
          studentId: e.student.studentId || "",
          name: e.student.fullName,
          email: e.student.email,
        };
        for (const date of dates) row[date] = CODE[recordMap.get(`${e.studentId}|${date}`) || ""] || "";
        row.percentage = counted ? Number(((present / counted) * 100).toFixed(1)) : 0;
        return row;
      });

    rows.sort((a, b) => {
      if (sortBy === "percentage") return Number(b.percentage) - Number(a.percentage);
      if (sortBy === "studentId") return String(a.studentId).localeCompare(String(b.studentId));
      return String(a.name).localeCompare(String(b.name));
    });

    const columns: ReportColumn[] = [
      { key: "studentId", label: "Student ID" },
      { key: "name", label: "Student Name" },
      ...dates.map((d) => ({ key: d, label: d })),
      { key: "percentage", label: "Attendance %" },
    ];

    if (format === "csv") {
      return download(new TextEncoder().encode(buildCsv(rows, columns)), "classpoint-attendance.csv", "text/csv; charset=utf-8");
    }
    if (format === "xlsx") {
      return download(buildXlsx(rows, columns, `${course?.courseCode || "Attendance"} ${from}-${to}`), "classpoint-attendance.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    }
    if (format === "pdf") {
      return download(buildPdf(`CLASSPOINT — ${course?.courseCode || "Attendance"} (${from} to ${to})`, rows, columns), "classpoint-attendance.pdf", "application/pdf");
    }

    const total = rows.length;
    const paginated = rows.slice((page - 1) * pageSize, page * pageSize);
    return ok({ columns, rows: paginated, total, page, pageSize, dates, course });
  }

  if (path.startsWith("/api/reports/student/") && method === "GET") {
    const user = await requireUser(request);
    const studentId = path.split("/").filter(Boolean)[3];
    if (user.role === "STUDENT" && user.id !== studentId) {
      throw new ApiError(403, "You can only view your own attendance report.", "FORBIDDEN");
    }
    const ids = await accessibleCourseIds(user);
    if (user.role !== "STUDENT" && ids && !ids.length) {
      throw new ApiError(403, "You have no assigned courses.", "FORBIDDEN");
    }
    const records = await prisma.attendanceRecord.findMany({
      where: {
        studentId,
        ...(ids ? { courseId: { in: ids } } : {}),
      },
      include: { course: true, session: true },
      orderBy: { attendanceDate: "desc" },
    });
    const counted = records.filter((r) => (COUNTED_STATUSES as readonly string[]).includes(r.status)).length;
    const present = records.filter((r) => r.status === ATTENDANCE_STATUS.PRESENT).length;
    return ok({
      records,
      summary: {
        totalCounted: counted,
        present,
        percentage: counted ? Number(((present / counted) * 100).toFixed(1)) : 0,
      },
    });
  }

  return null;
}
