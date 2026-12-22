import { prisma } from "./db.js";
import { formatDateOnly, parseDateOnly } from "./timetable.js";
import { audit } from "./audit.js";
import { notifyCourseAdmins, notifyCourseStudents } from "./notifications.js";
import { ATTENDANCE_STATUS, SESSION_STATUS } from "../shared/constants.js";

export interface FinaliseResult {
  sessionId: string;
  alreadyFinalised: boolean;
  created: number;
  totalStudents: number;
  status: string;
}

export async function finaliseSession(sessionId: string): Promise<FinaliseResult> {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: { course: true },
  });
  if (!session) throw new Error(`Attendance session ${sessionId} not found`);

  if (session.finalisedAt) {
    return {
      sessionId,
      alreadyFinalised: true,
      created: 0,
      totalStudents: 0,
      status: session.status,
    };
  }

  const cancelled = session.scheduleId
    ? Boolean(
        await prisma.scheduleException.findFirst({
          where: {
            scheduleId: session.scheduleId,
            exceptionDate: parseDateOnly(session.sessionDate),
            exceptionType: "CANCELLED",
          },
        }),
      )
    : false;

  const targetStatus = cancelled ? ATTENDANCE_STATUS.CANCELLED : ATTENDANCE_STATUS.ABSENT;
  const finalStatus = cancelled
    ? SESSION_STATUS.CANCELLED
    : session.status === SESSION_STATUS.CLOSED
      ? SESSION_STATUS.CLOSED
      : SESSION_STATUS.EXPIRED;

  const result = await prisma.$transaction(async (tx) => {
    const enrolments = await tx.courseEnrolment.findMany({
      where: { courseId: session.courseId, enrolmentStatus: "ACTIVE" },
      select: { studentId: true },
    });
    const studentIds = enrolments.map((e) => e.studentId);

    let created = 0;
    for (const studentId of studentIds) {
      const existing = await tx.attendanceRecord.findUnique({
        where: { sessionId_studentId: { sessionId, studentId } },
      });
      if (!existing) {
        await tx.attendanceRecord.create({
          data: {
            sessionId,
            courseId: session.courseId,
            studentId,
            attendanceDate: session.sessionDate,
            status: targetStatus,
            source: cancelled ? "SYSTEM_CANCELLED" : "SYSTEM_ABSENCE",
            finalisedAt: new Date(),
          },
        });
        created += 1;
      } else if (cancelled && existing.status !== ATTENDANCE_STATUS.CANCELLED) {
        await tx.attendanceRecord.update({
          where: { id: existing.id },
          data: {
            status: ATTENDANCE_STATUS.CANCELLED,
            source: "SYSTEM_CANCELLED",
            finalisedAt: new Date(),
          },
        });
      } else if (!existing.finalisedAt) {
        await tx.attendanceRecord.update({
          where: { id: existing.id },
          data: { finalisedAt: new Date() },
        });
      }
    }

    const presentCount = await tx.attendanceRecord.count({
      where: { sessionId, status: ATTENDANCE_STATUS.PRESENT },
    });
    await tx.attendanceLiveCount.upsert({
      where: { sessionId },
      create: { sessionId, presentCount },
      update: { presentCount },
    });

    await tx.attendanceSession.update({
      where: { id: sessionId },
      data: {
        status: finalStatus,
        closedAt: session.closedAt ?? new Date(),
        finalisedAt: new Date(),
      },
    });

    return { created, totalStudents: studentIds.length };
  });

  await audit(null, cancelled ? "SESSION_CANCELLED_FINALISED" : "SESSION_FINALISED", "attendance_session", sessionId, {
    created: result.created,
    totalStudents: result.totalStudents,
    status: targetStatus,
  });

  await notifyCourseAdmins(
    session.courseId,
    cancelled ? "Lecture cancelled" : "Attendance finalised",
    cancelled
      ? `${session.course.courseCode} on ${formatDateOnly(session.sessionDate)} was cancelled. No absences were recorded.`
      : `${session.course.courseCode} attendance was finalised. ${result.created} absence record(s) were added.`,
    cancelled ? "WARNING" : "INFO",
    sessionId,
  );

  if (!cancelled && result.created > 0) {
    await notifyCourseStudents(
      session.courseId,
      "Attendance finalised",
      `Your attendance for ${session.course.courseCode} on ${formatDateOnly(session.sessionDate)} has been recorded as absent because no attendance was marked during the session.`,
      "WARNING",
      sessionId,
    );
  }

  return {
    sessionId,
    alreadyFinalised: false,
    created: result.created,
    totalStudents: result.totalStudents,
    status: finalStatus,
  };
}

export async function finaliseExpiredSessions() {
  const now = new Date();
  const sessions = await prisma.attendanceSession.findMany({
    where: {
      finalisedAt: null,
      OR: [
        { status: SESSION_STATUS.ACTIVE, expiryTime: { lte: now } },
        { status: SESSION_STATUS.CLOSED },
      ],
    },
    select: { id: true },
  });
  const results = [];
  for (const session of sessions) {
    results.push(await finaliseSession(session.id));
  }
  return results;
}

export async function notifyExpiringSessions() {
  const now = new Date();
  const soon = new Date(now.getTime() + 15 * 60 * 1000);
  const sessions = await prisma.attendanceSession.findMany({
    where: {
      status: SESSION_STATUS.ACTIVE,
      finalisedAt: null,
      expiryTime: { gt: now, lte: soon },
    },
    include: { course: true },
  });
  for (const session of sessions) {
    await notifyCourseStudents(
      session.courseId,
      "Attendance session closing soon",
      `${session.course.courseCode} attendance closes at ${session.expiryTime.toISOString()}.`,
      "WARNING",
      session.id,
    );
  }
  return sessions.length;
}
