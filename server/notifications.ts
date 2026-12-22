import { prisma } from "./db.js";

export async function notify(
  userId: string,
  title: string,
  message: string,
  type = "INFO",
  relatedId?: string,
) {
  await prisma.notification.create({
    data: { userId, title, message, type, relatedId: relatedId ?? null },
  });
}

export async function notifyCourseStudents(
  courseId: string,
  title: string,
  message: string,
  type = "INFO",
  relatedId?: string,
) {
  const enrolments = await prisma.courseEnrolment.findMany({
    where: { courseId, enrolmentStatus: "ACTIVE" },
    select: { studentId: true },
  });
  if (!enrolments.length) return;
  await prisma.notification.createMany({
    data: enrolments.map((e) => ({
      userId: e.studentId,
      title,
      message,
      type,
      relatedId: relatedId ?? null,
    })),
  });
}

export async function notifyCourseAdmins(
  courseId: string,
  title: string,
  message: string,
  type = "INFO",
  relatedId?: string,
) {
  const assignments = await prisma.courseAdministrator.findMany({
    where: { courseId },
    select: { userId: true },
  });
  if (!assignments.length) return;
  await prisma.notification.createMany({
    data: assignments.map((a) => ({
      userId: a.userId,
      title,
      message,
      type,
      relatedId: relatedId ?? null,
    })),
  });
}
