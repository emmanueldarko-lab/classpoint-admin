import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../server/db.js";
import { call, createUser, login, resetDb, seedBase } from "./helpers.js";

describe("authentication and role-based access", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("registers a student with a unique student ID and starts a session", async () => {
    const response = await call("/api/auth/register", {
      method: "POST",
      body: {
        fullName: "Ama Mensah",
        studentId: "PU1001",
        email: "ama@test.dev",
        password: "Student@123",
        confirmPassword: "Student@123",
        programme: "Computer Science",
        level: "300",
      },
    });
    expect(response.status).toBe(201);
    expect(response.body.data.role).toBe("STUDENT");
    expect(response.cookie).toContain("classpoint_session=");

    const me = await call("/api/auth/me", { cookie: response.cookie });
    expect(me.status).toBe(200);
    expect(me.body.data.studentId).toBe("PU1001");
  });

  it("rejects duplicate student IDs", async () => {
    const payload = {
      fullName: "Kwame Mensah",
      studentId: "PU2002",
      email: "kwame@test.dev",
      password: "Student@123",
      confirmPassword: "Student@123",
    };
    expect((await call("/api/auth/register", { method: "POST", body: payload })).status).toBe(201);
    const duplicate = await call("/api/auth/register", {
      method: "POST",
      body: { ...payload, email: "another@test.dev" },
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_ACCOUNT");
  });

  it("rejects invalid login credentials", async () => {
    await createUser("STUDENT", "LOG");
    const response = await call("/api/auth/login", {
      method: "POST",
      body: { email: "log@test.dev", password: "WrongPassword" },
    });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("prevents a student from activating attendance", async () => {
    const base = await seedBase();
    const cookie = await login("stu@test.dev");
    const response = await call("/api/attendance-sessions/activate", {
      method: "POST",
      cookie,
      body: {
        courseId: base.course.id,
        scheduleId: base.schedule.id,
        classroomId: base.classroom.id,
        latitude: 5.6037,
        longitude: -0.187,
        gpsAccuracy: 10,
        durationMinutes: 180,
      },
    });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  it("prevents a representative from administering an unassigned course", async () => {
    await seedBase();
    const otherCourse = await prisma.course.create({
      data: {
        courseCode: "NET301",
        courseTitle: "Networks",
        departmentId: (await prisma.department.findFirstOrThrow()).id,
      },
    });
    const cookie = await login("rep@test.dev");
    const response = await call("/api/schedules", {
      method: "POST",
      cookie,
      body: {
        courseId: otherCourse.id,
        dayOfWeek: 2,
        startTime: "10:00",
        endTime: "12:00",
        classroomId: (await prisma.classroom.findFirstOrThrow()).id,
        effectiveStartDate: "2026-01-01",
        effectiveEndDate: "2026-12-31",
      },
    });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("COURSE_FORBIDDEN");
  });
});
