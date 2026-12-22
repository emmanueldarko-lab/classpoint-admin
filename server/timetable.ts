import { prisma } from "./db.js";

export function parseDateOnly(value: string | Date) {
  if (value instanceof Date) return new Date(value.toISOString().slice(0, 10) + "T00:00:00.000Z");
  return new Date(`${value}T00:00:00.000Z`);
}

export function formatDateOnly(value: Date | string) {
  const date = typeof value === "string" ? new Date(value) : value;
  return date.toISOString().slice(0, 10);
}

export function combineDateAndTime(date: string | Date, time: string) {
  const day = formatDateOnly(date);
  return new Date(`${day}T${time}:00.000Z`);
}

export function minutesBetween(start: string, end: string) {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return (eh * 60 + em) - (sh * 60 + sm);
}

export interface ResolvedLecture {
  scheduleId: string;
  courseId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  classroomId: string;
  date: Date;
  cancelled: boolean;
  exceptionType: string | null;
  reason: string | null;
}

export async function resolveLecturesForDate(
  courseId: string,
  date: string | Date,
): Promise<ResolvedLecture[]> {
  const day = parseDateOnly(date);
  const dayOfWeek = day.getUTCDay();
  const schedules = await prisma.lectureSchedule.findMany({
    where: {
      courseId,
      dayOfWeek,
      status: "ACTIVE",
      effectiveStartDate: { lte: day },
      effectiveEndDate: { gte: day },
    },
    orderBy: { startTime: "asc" },
  });
  if (!schedules.length) return [];

  const exceptions = await prisma.scheduleException.findMany({
    where: {
      scheduleId: { in: schedules.map((s) => s.id) },
      exceptionDate: day,
    },
  });

  return schedules.map((s) => {
    const exception = exceptions.find((e) => e.scheduleId === s.id);
    const base: ResolvedLecture = {
      scheduleId: s.id,
      courseId: s.courseId,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      classroomId: s.classroomId,
      date: day,
      cancelled: false,
      exceptionType: exception?.exceptionType ?? null,
      reason: exception?.reason ?? null,
    };
    if (!exception) return base;
    if (exception.exceptionType === "CANCELLED") return { ...base, cancelled: true };
    return {
      ...base,
      startTime: exception.replacementStartTime ?? base.startTime,
      endTime: exception.replacementEndTime ?? base.endTime,
      classroomId: exception.replacementClassroomId ?? base.classroomId,
    };
  });
}

export async function lecturesForStudentDate(userId: string, date: string | Date) {
  const enrolments = await prisma.courseEnrolment.findMany({
    where: { studentId: userId, enrolmentStatus: "ACTIVE" },
    select: { courseId: true },
  });
  const courseIds = enrolments.map((e) => e.courseId);
  if (!courseIds.length) return [];
  const groups = await Promise.all(courseIds.map((id) => resolveLecturesForDate(id, date)));
  return groups.flat();
}

export async function lecturesForCoursesDate(courseIds: string[], date: string | Date) {
  const groups = await Promise.all(courseIds.map((id) => resolveLecturesForDate(id, date)));
  return groups.flat();
}

export async function lecturesForAllCoursesDate(date: string | Date) {
  const courses = await prisma.course.findMany({ select: { id: true } });
  return lecturesForCoursesDate(courses.map((c) => c.id), date);
}
