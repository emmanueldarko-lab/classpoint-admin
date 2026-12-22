import bcrypt from "bcryptjs";
import { prisma } from "../server/db.js";
import { handleRequest } from "../server/app.js";

export const TEST_DATE = "2026-12-21"; // Monday
export const PASSWORD = "Student@123";

export async function resetDb() {
  await prisma.attendanceRecord.deleteMany();
  await prisma.attendanceLiveCount.deleteMany();
  await prisma.attendanceSession.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.attendanceCorrectionRequest.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.authSession.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.rateLimit.deleteMany();
  await prisma.scheduleException.deleteMany();
  await prisma.lectureSchedule.deleteMany();
  await prisma.courseEnrolment.deleteMany();
  await prisma.courseAdministrator.deleteMany();
  await prisma.course.deleteMany();
  await prisma.semester.deleteMany();
  await prisma.classroom.deleteMany();
  await prisma.department.deleteMany();
  await prisma.user.deleteMany();
  await prisma.systemSetting.deleteMany();
}

export async function call(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string; origin?: string } = {},
) {
  const headers: Record<string, string> = { "x-forwarded-for": "127.0.0.1" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  if (options.origin) headers.origin = options.origin;
  const request = new Request(`http://localhost${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const response = await handleRequest(request);
  const payload = await response.json().catch(() => null);
  const setCookies =
    (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ||
    (response.headers.get("set-cookie") ? [response.headers.get("set-cookie")!] : []);
  return {
    status: response.status,
    body: payload,
    cookie: setCookies.map((c) => c.split(";")[0]).join("; "),
  };
}

export async function createUser(role: string, suffix: string) {
  return prisma.user.create({
    data: {
      fullName: `Test ${role} ${suffix}`,
      studentId: `${suffix}001`,
      email: `${suffix.toLowerCase()}@test.dev`,
      passwordHash: await bcrypt.hash(PASSWORD, 10),
      role,
    },
  });
}

export async function login(email: string, password = PASSWORD) {
  const response = await call("/api/auth/login", { method: "POST", body: { email, password } });
  if (response.status !== 200) throw new Error(`Login failed: ${JSON.stringify(response.body)}`);
  return response.cookie;
}

export async function seedBase() {
  const department = await prisma.department.create({ data: { name: "Computer Science", code: "CSC" } });
  const semester = await prisma.semester.create({
    data: {
      name: "Semester 1",
      academicYear: "2025/2026",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      status: "ACTIVE",
    },
  });
  const classroom = await prisma.classroom.create({
    data: { name: "Hall A", building: "Main", latitude: 5.6037, longitude: -0.187, geofenceRadius: 5.15 },
  });
  const course = await prisma.course.create({
    data: {
      courseCode: "WAD301",
      courseTitle: "Web Application Development",
      departmentId: department.id,
      semesterId: semester.id,
      creditHours: 3,
    },
  });
  const representative = await createUser("COURSE_REPRESENTATIVE", "REP");
  const student = await createUser("STUDENT", "STU");
  await prisma.courseAdministrator.create({ data: { userId: representative.id, courseId: course.id } });
  await prisma.courseEnrolment.create({ data: { studentId: student.id, courseId: course.id, semesterId: semester.id } });
  const schedule = await prisma.lectureSchedule.create({
    data: {
      courseId: course.id,
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "11:00",
      classroomId: classroom.id,
      effectiveStartDate: new Date("2026-01-01T00:00:00.000Z"),
      effectiveEndDate: new Date("2026-12-31T00:00:00.000Z"),
    },
  });
  return { department, semester, classroom, course, representative, student, schedule };
}

export async function createAttendanceSession(
  base: Awaited<ReturnType<typeof seedBase>>,
  options: { expiryHours?: number; status?: string } = {},
) {
  const now = new Date();
  const session = await prisma.attendanceSession.create({
    data: {
      courseId: base.course.id,
      scheduleId: base.schedule.id,
      activatedBy: base.representative.id,
      classroomId: base.classroom.id,
      latitude: base.classroom.latitude,
      longitude: base.classroom.longitude,
      gpsAccuracy: 12,
      geofenceRadius: base.classroom.geofenceRadius,
      durationMinutes: 180,
      sessionDate: new Date(`${TEST_DATE}T00:00:00.000Z`),
      startTime: now,
      expiryTime: new Date(now.getTime() + (options.expiryHours ?? 3) * 3600000),
      status: options.status || "ACTIVE",
    },
  });
  await prisma.attendanceLiveCount.create({ data: { sessionId: session.id, presentCount: 0 } });
  return session;
}
