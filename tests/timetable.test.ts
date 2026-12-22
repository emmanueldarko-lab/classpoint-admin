import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../server/db.js";
import { resolveLecturesForDate, formatDateOnly } from "../server/timetable.js";
import { resetDb, seedBase, TEST_DATE } from "./helpers.js";

describe("recurring timetable and exceptions", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("shows a weekly lecture on the correct day", async () => {
    const base = await seedBase();
    const lectures = await resolveLecturesForDate(base.course.id, TEST_DATE);
    expect(lectures).toHaveLength(1);
    expect(lectures[0].scheduleId).toBe(base.schedule.id);
    expect(lectures[0].startTime).toBe("09:00");
    expect(lectures[0].classroomId).toBe(base.classroom.id);
    expect(formatDateOnly(lectures[0].date)).toBe(TEST_DATE);
  });

  it("does not show the weekly lecture on another day", async () => {
    const base = await seedBase();
    const lectures = await resolveLecturesForDate(base.course.id, "2026-12-22");
    expect(lectures).toHaveLength(0);
  });

  it("marks a cancelled lecture without deleting the schedule", async () => {
    const base = await seedBase();
    await prisma.scheduleException.create({
      data: {
        scheduleId: base.schedule.id,
        exceptionDate: new Date(`${TEST_DATE}T00:00:00.000Z`),
        exceptionType: "CANCELLED",
        reason: "Lecturer unavailable",
      },
    });
    const lectures = await resolveLecturesForDate(base.course.id, TEST_DATE);
    expect(lectures).toHaveLength(1);
    expect(lectures[0].cancelled).toBe(true);
    expect(lectures[0].reason).toBe("Lecturer unavailable");
  });

  it("applies a temporary classroom change for one date only", async () => {
    const base = await seedBase();
    const newRoom = await prisma.classroom.create({
      data: { name: "Lab 2", building: "Block B", latitude: 5.604, longitude: -0.188, geofenceRadius: 8 },
    });
    await prisma.scheduleException.create({
      data: {
        scheduleId: base.schedule.id,
        exceptionDate: new Date(`${TEST_DATE}T00:00:00.000Z`),
        exceptionType: "CLASSROOM_CHANGE",
        replacementClassroomId: newRoom.id,
      },
    });
    const changed = await resolveLecturesForDate(base.course.id, TEST_DATE);
    expect(changed[0].classroomId).toBe(newRoom.id);
    const nextWeek = await resolveLecturesForDate(base.course.id, "2026-12-28");
    expect(nextWeek[0].classroomId).toBe(base.classroom.id);
  });

  it("does not rewrite historical attendance when a timetable changes", async () => {
    const base = await seedBase();
    const session = await prisma.attendanceSession.create({
      data: {
        courseId: base.course.id,
        scheduleId: base.schedule.id,
        activatedBy: base.representative.id,
        classroomId: base.classroom.id,
        latitude: base.classroom.latitude,
        longitude: base.classroom.longitude,
        gpsAccuracy: 8,
        geofenceRadius: base.classroom.geofenceRadius,
        durationMinutes: 180,
        sessionDate: new Date(`${TEST_DATE}T00:00:00.000Z`),
        expiryTime: new Date(Date.now() + 3600000),
        status: "EXPIRED",
      },
    });
    const record = await prisma.attendanceRecord.create({
      data: {
        sessionId: session.id,
        courseId: base.course.id,
        studentId: base.student.id,
        attendanceDate: new Date(`${TEST_DATE}T00:00:00.000Z`),
        status: "PRESENT",
      },
    });
    await prisma.lectureSchedule.update({
      where: { id: base.schedule.id },
      data: { startTime: "14:00" },
    });
    const unchanged = await prisma.attendanceRecord.findUniqueOrThrow({ where: { id: record.id } });
    expect(unchanged.status).toBe("PRESENT");
    expect(unchanged.sessionId).toBe(session.id);
  });
});
