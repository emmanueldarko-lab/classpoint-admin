import { z } from "zod";
import { ApiError } from "./responses.js";

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm");
const optionalText = (max = 500) => z.string().trim().max(max).optional().nullable();

export const schemas = {
  register: z
    .object({
      fullName: z.string().trim().min(2).max(120),
      studentId: z.string().trim().min(2).max(40),
      email: z.string().trim().toLowerCase().email(),
      password: z.string().min(8).max(128),
      confirmPassword: z.string().min(8).max(128),
      departmentId: optionalText(64),
      programme: optionalText(120),
      level: optionalText(40),
      academicYear: optionalText(40),
    })
    .refine((v) => v.password === v.confirmPassword, {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    }),

  login: z.object({
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(1),
  }),

  forgotPassword: z.object({ email: z.string().trim().toLowerCase().email() }),

  resetPassword: z.object({
    token: z.string().min(20),
    password: z.string().min(8).max(128),
  }),

  profileUpdate: z.object({
    fullName: z.string().trim().min(2).max(120),
    programme: optionalText(120),
    level: optionalText(40),
    academicYear: optionalText(40),
  }),

  passwordChange: z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(128),
  }),

  course: z.object({
    courseCode: z.string().trim().min(2).max(30),
    courseTitle: z.string().trim().min(2).max(180),
    departmentId: z.string().trim().min(1),
    creditHours: z.coerce.number().int().min(1).max(12).default(3),
    semesterId: optionalText(64),
  }),

  enrolment: z.object({
    studentId: z.string().trim().min(1),
    courseId: z.string().trim().min(1),
    semesterId: optionalText(64),
  }),

  classroom: z.object({
    name: z.string().trim().min(2).max(120),
    building: optionalText(120),
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    geofenceRadius: z.coerce.number().min(1).max(1000).default(5.15),
  }),

  schedule: z.object({
    courseId: z.string().trim().min(1),
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    startTime: time,
    endTime: time,
    classroomId: z.string().trim().min(1),
    effectiveStartDate: dateOnly,
    effectiveEndDate: dateOnly,
    status: z.string().trim().max(20).default("ACTIVE"),
  }),

  scheduleException: z.object({
    scheduleId: z.string().trim().min(1),
    exceptionDate: dateOnly,
    exceptionType: z.enum(["CANCELLED", "RESCHEDULED", "CLASSROOM_CHANGE"]),
    replacementStartTime: time.optional().nullable(),
    replacementEndTime: time.optional().nullable(),
    replacementClassroomId: optionalText(64),
    reason: optionalText(500),
  }),

  activateSession: z.object({
    courseId: z.string().trim().min(1),
    // scheduleId is optional: when omitted the session is an ad-hoc lecture
    // that does not need a timetable entry for the chosen date.
    scheduleId: z.string().trim().min(1).optional(),
    classroomId: z.string().trim().min(1),
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    gpsAccuracy: z.coerce.number().min(0).max(5000),
    durationMinutes: z.coerce.number().int().min(5).max(720).default(180),
    sessionDate: dateOnly.optional(),
  }),

  markAttendance: z.object({
    sessionId: z.string().trim().min(1),
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    accuracy: z.coerce.number().min(0).max(5000),
  }),

  correction: z.object({
    attendanceRecordId: z.string().trim().min(1),
    requestedStatus: z.enum(["PRESENT", "EXCUSED"]),
    reason: z.string().trim().min(10).max(1000),
  }),

  correctionReview: z.object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: optionalText(500),
  }),

  userCreate: z.object({
    fullName: z.string().trim().min(2).max(120),
    studentId: z.string().trim().min(2).max(40),
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(8).max(128),
    role: z.enum(["STUDENT", "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN"]).default("STUDENT"),
    courseId: optionalText(64),
    departmentId: optionalText(64),
    programme: optionalText(120),
    level: optionalText(40),
  }),

  roleUpdate: z.object({
    role: z.enum(["STUDENT", "COURSE_REPRESENTATIVE", "UNIVERSITY_ADMIN", "SUPER_ADMIN"]),
  }),

  semester: z.object({
    name: z.string().trim().min(2).max(80),
    academicYear: z.string().trim().min(4).max(20),
    startDate: dateOnly,
    endDate: dateOnly,
    status: z.string().trim().max(20).default("UPCOMING"),
  }),

  department: z.object({
    name: z.string().trim().min(2).max(120),
    code: z.string().trim().min(2).max(20),
  }),

  courseAssignment: z.object({
    userId: z.string().trim().min(1),
    courseId: z.string().trim().min(1),
  }),

  resolveUnactivated: z.object({
    courseId: z.string().trim().min(1),
    date: dateOnly,
    resolution: z.enum(["HELD", "CANCELLED"]),
    reason: optionalText(500),
  }),

  manualRecord: z.object({
    courseId: z.string().trim().min(1),
    studentId: z.string().trim().min(1),
    date: dateOnly,
    status: z.enum(["PRESENT", "ABSENT", "EXCUSED", "CANCELLED"]),
    reason: z.string().trim().min(5).max(500),
  }),

  setting: z.object({
    value: z.string().trim().min(1).max(500),
  }),
};

export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ApiError(400, "Please check the submitted information.", "VALIDATION_ERROR", result.error.flatten());
  }
  return result.data;
}

export async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 64 * 1024) throw new ApiError(413, "Request body is too large.", "PAYLOAD_TOO_LARGE");
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "A valid JSON body is required.", "INVALID_JSON");
  }
}
