import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../server/db.js";
import { finaliseExpiredSessions, finaliseSession } from "../server/finalise.js";
import { call, createAttendanceSession, createUser, login, resetDb, seedBase, TEST_DATE } from "./helpers.js";

describe("automatic absence processing", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("marks only missing students absent and keeps present records", async () => {
    const base = await seedBase();
    const student2 = await createUser("STUDENT", "ST2");
    const student3 = await createUser("STUDENT", "ST3");
    for (const s of [student2, student3]) {
      await prisma.courseEnrolment.create({ data: { studentId: s.id, courseId: base.course.id } });
    }
    const session = await createAttendanceSession(base, { expiryHours: -1 });
    await prisma.attendanceRecord.create({
      data: {
        sessionId: session.id,
        courseId: base.course.id,
        studentId: base.student.id,
        attendanceDate: new Date(`${TEST_DATE}T00:00:00.000Z`),
        status: "PRESENT",
        source: "STUDENT_GPS",
      },
    });

    const results = await finaliseExpiredSessions();
    expect(results).toHaveLength(1);
    expect(results[0].created).toBe(2);

    const records = await prisma.attendanceRecord.findMany({ where: { sessionId: session.id } });
    expect(records).toHaveLength(3);
    expect(records.filter((r) => r.status === "PRESENT")).toHaveLength(1);
    expect(records.filter((r) => r.status === "ABSENT")).toHaveLength(2);
    const finalised = await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(finalised.finalisedAt).not.toBeNull();
  });

  it("is idempotent when the expiry job runs more than once", async () => {
    const base = await seedBase();
    const session = await createAttendanceSession(base, { expiryHours: -1 });
    await finaliseExpiredSessions();
    const second = await finaliseExpiredSessions();
    expect(second).toHaveLength(0);
    const records = await prisma.attendanceRecord.findMany({ where: { sessionId: session.id } });
    expect(records).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: "SESSION_FINALISED" } })).toBe(1);
  });

  it("does not create absences for a cancelled lecture", async () => {
    const base = await seedBase();
    await prisma.scheduleException.create({
      data: {
        scheduleId: base.schedule.id,
        exceptionDate: new Date(`${TEST_DATE}T00:00:00.000Z`),
        exceptionType: "CANCELLED",
        reason: "Campus closed",
      },
    });
    const session = await createAttendanceSession(base, { expiryHours: -1 });
    await finaliseSession(session.id);
    const records = await prisma.attendanceRecord.findMany({ where: { sessionId: session.id } });
    expect(records).toHaveLength(1);
    expect(records[0].status).toBe("CANCELLED");
    expect(records.filter((r) => r.status === "ABSENT")).toHaveLength(0);
  });

  it("makes records available without the student logging in", async () => {
    const base = await seedBase();
    const session = await createAttendanceSession(base, { expiryHours: -1 });
    await finaliseExpiredSessions();
    const record = await prisma.attendanceRecord.findUniqueOrThrow({
      where: { sessionId_studentId: { sessionId: session.id, studentId: base.student.id } },
    });
    expect(record.status).toBe("ABSENT");
    expect(record.finalisedAt).not.toBeNull();
    const cookie = await login("stu@test.dev");
    const response = await call("/api/attendance/my-records", { cookie });
    expect(response.status).toBe(200);
    expect(response.body.data.some((r: { id: string }) => r.id === record.id)).toBe(true);
  });

  it("finalises safely when a representative closes a session early", async () => {
    const base = await seedBase();
    const session = await createAttendanceSession(base);
    const cookie = await login("rep@test.dev");
    const response = await call(`/api/attendance-sessions/${session.id}/close`, { method: "POST", cookie });
    expect(response.status).toBe(200);
    expect(response.body.data.created).toBe(1);
    const records = await prisma.attendanceRecord.findMany({ where: { sessionId: session.id } });
    expect(records[0].status).toBe("ABSENT");
  });
});
