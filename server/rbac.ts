import { prisma } from "./db.js";
import { ApiError } from "./responses.js";
import { isAdminRole } from "./auth.js";
import type { SessionUser } from "../shared/types.js";

export async function canAdministerCourse(user: SessionUser, courseId: string) {
  if (isAdminRole(user.role)) return true;
  if (user.role !== "COURSE_REPRESENTATIVE") return false;
  const assignment = await prisma.courseAdministrator.findUnique({
    where: { userId_courseId: { userId: user.id, courseId } },
  });
  return Boolean(assignment);
}

export async function assertCourseAdmin(user: SessionUser, courseId: string) {
  if (!(await canAdministerCourse(user, courseId))) {
    throw new ApiError(403, "You are not assigned to this course.", "COURSE_FORBIDDEN");
  }
}

/**
 * Taking attendance is an operational action, not a course-administration
 * action. Any teaching staff member (course rep, university admin or super
 * admin) may open and close a session for any course they select, so that a
 * rep can cover another lecturer's class at short notice. Sensitive
 * administrative actions (editing schedules, reports, manual grade changes)
 * still go through assertCourseAdmin.
 */
export function assertCanTakeAttendance(user: SessionUser) {
  if (user.role !== "COURSE_REPRESENTATIVE" && !isAdminRole(user.role)) {
    throw new ApiError(403, "You are not allowed to take attendance.", "FORBIDDEN");
  }
}

export async function assertStudentEnrolled(userId: string, courseId: string) {
  const enrolment = await prisma.courseEnrolment.findFirst({
    where: { studentId: userId, courseId, enrolmentStatus: "ACTIVE" },
  });
  if (!enrolment) {
    throw new ApiError(403, "You are not enrolled in this course.", "NOT_ENROLLED");
  }
  return enrolment;
}

export async function accessibleCourseIds(user: SessionUser) {
  if (isAdminRole(user.role)) return null; // null means all courses
  if (user.role === "COURSE_REPRESENTATIVE") {
    const assignments = await prisma.courseAdministrator.findMany({
      where: { userId: user.id },
      select: { courseId: true },
    });
    return assignments.map((a) => a.courseId);
  }
  const enrolments = await prisma.courseEnrolment.findMany({
    where: { studentId: user.id, enrolmentStatus: "ACTIVE" },
    select: { courseId: true },
  });
  return enrolments.map((e) => e.courseId);
}
