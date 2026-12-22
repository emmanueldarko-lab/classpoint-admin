import bcrypt from "bcryptjs";
import { prisma } from "../server/db.js";

if (process.env.NODE_ENV === "production" && process.env.ALLOW_SEED !== "yes") {
  throw new Error("Refusing to seed a production database. Set ALLOW_SEED=yes only if you intentionally want demo data.");
}

const passwordHash = await bcrypt.hash("Student@123", 10);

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

const department = await prisma.department.create({ data: { name: "Computer Science", code: "CSC" } });
const semester = await prisma.semester.create({
  data: {
    name: "Semester 1",
    academicYear: "2025/2026",
    startDate: new Date("2025-09-01T00:00:00.000Z"),
    endDate: new Date("2026-05-31T00:00:00.000Z"),
    status: "ACTIVE",
  },
});
const classroom = await prisma.classroom.create({
  data: {
    name: "Lecture Hall A",
    building: "Main Building",
    latitude: 5.6037,
    longitude: -0.187,
    geofenceRadius: 5.15,
  },
});
const course = await prisma.course.create({
  data: {
    courseCode: "WAD301",
    courseTitle: "Web Application Development",
    departmentId: department.id,
    creditHours: 3,
    semesterId: semester.id,
  },
});
const representative = await prisma.user.create({
  data: {
    fullName: "Demo Representative",
    studentId: "REP001",
    email: "rep@classpoint.test",
    passwordHash,
    role: "COURSE_REPRESENTATIVE",
    departmentId: department.id,
    programme: "Computer Science",
  },
});
const student = await prisma.user.create({
  data: {
    fullName: "Demo Student",
    studentId: "PU001",
    email: "student@classpoint.test",
    passwordHash,
    role: "STUDENT",
    departmentId: department.id,
    programme: "Computer Science",
    level: "300",
    academicYear: "2025/2026",
  },
});
await prisma.courseAdministrator.create({ data: { userId: representative.id, courseId: course.id } });
await prisma.courseEnrolment.create({ data: { studentId: student.id, courseId: course.id, semesterId: semester.id } });
await prisma.lectureSchedule.create({
  data: {
    courseId: course.id,
    dayOfWeek: 1,
    startTime: "09:00",
    endTime: "11:00",
    classroomId: classroom.id,
    effectiveStartDate: new Date("2025-09-01T00:00:00.000Z"),
    effectiveEndDate: new Date("2026-05-31T00:00:00.000Z"),
  },
});
await prisma.systemSetting.upsert({
  where: { key: "gps_accuracy_threshold_m" },
  create: { key: "gps_accuracy_threshold_m", value: "25" },
  update: { value: "25" },
});

console.log("Seeded local development data:");
console.log("  Representative: rep@classpoint.test / Student@123");
console.log("  Student:        student@classpoint.test / Student@123");
console.log("  Course:         WAD301, Monday 09:00-11:00, Lecture Hall A");
await prisma.$disconnect();
