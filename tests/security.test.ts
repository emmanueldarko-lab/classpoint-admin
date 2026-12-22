import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../server/db.js";
import { call, createAttendanceSession, login, resetDb, seedBase } from "./helpers.js";

describe("security and private configuration", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("rejects unauthenticated protected API requests", async () => {
    expect((await call("/api/auth/me")).status).toBe(401);
    expect((await call("/api/courses")).status).toBe(401);
    expect((await call("/api/attendance/my-records")).status).toBe(401);
  });

  it("prevents a student from using administrative record endpoints", async () => {
    const base = await seedBase();
    const cookie = await login("stu@test.dev");
    const response = await call("/api/attendance/manual-record", {
      method: "POST",
      cookie,
      body: { courseId: base.course.id, studentId: base.student.id, date: "2026-12-21", status: "PRESENT", reason: "I was there" },
    });
    expect(response.status).toBe(403);
  });

  it("does not expose private environment values in public config", async () => {
    process.env.CRON_SECRET = "super-secret-cron-value";
    process.env.DATABASE_URL = "file:./test.db";
    const response = await call("/api/config");
    expect(response.status).toBe(200);
    const text = JSON.stringify(response.body);
    expect(text).not.toContain("super-secret-cron-value");
    expect(text.toLowerCase()).not.toContain("database_url");
    expect(Object.keys(response.body.data).sort()).toEqual(["realtimeEnabled", "supabaseAnonKey", "supabaseUrl"]);
  });

  it("rejects a mismatched request origin", async () => {
    const response = await call("/api/auth/login", {
      method: "POST",
      origin: "https://evil.example",
      body: { email: "nobody@test.dev", password: "password" },
    });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("BAD_ORIGIN");
  });

  it("prevents a representative from exporting an unassigned course", async () => {
    const base = await seedBase();
    const other = await prisma.course.create({
      data: { courseCode: "NET301", courseTitle: "Networks", departmentId: base.department.id },
    });
    const cookie = await login("rep@test.dev");
    const response = await call(`/api/reports/attendance?courseId=${other.id}`, { cookie });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("COURSE_FORBIDDEN");
  });

  it("prevents a student from viewing another user's report", async () => {
    const base = await seedBase();
    const cookie = await login("stu@test.dev");
    const response = await call(`/api/reports/student/${base.representative.id}`, { cookie });
    expect(response.status).toBe(403);
  });

  it("does not let a student alter a session location", async () => {
    const base = await seedBase();
    const session = await createAttendanceSession(base);
    const cookie = await login("stu@test.dev");
    const response = await call("/api/attendance-sessions/activate", {
      method: "POST",
      cookie,
      body: {
        courseId: base.course.id,
        scheduleId: base.schedule.id,
        classroomId: base.classroom.id,
        latitude: 999,
        longitude: -0.187,
        gpsAccuracy: 10,
        durationMinutes: 180,
      },
    });
    expect(response.status).toBe(403);
    const unchanged = await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(unchanged.latitude).toBe(base.classroom.latitude);
  });
});
