import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./db.js";
import { env, isHttpsApp } from "./env.js";
import { ApiError } from "./responses.js";
import { SESSION_COOKIE_NAME, SESSION_TTL_HOURS } from "../shared/constants.js";
import type { Role, SessionUser } from "../shared/types.js";

export function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function toSessionUser(user: {
  id: string;
  fullName: string;
  studentId: string | null;
  email: string;
  role: string;
  departmentId: string | null;
  programme: string | null;
  level: string | null;
  academicYear: string | null;
  accountStatus: string;
}): SessionUser {
  return {
    id: user.id,
    fullName: user.fullName,
    studentId: user.studentId,
    email: user.email,
    role: user.role as Role,
    departmentId: user.departmentId,
    programme: user.programme,
    level: user.level,
    academicYear: user.academicYear,
    accountStatus: user.accountStatus,
  };
}

export async function createSession(userId: string) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000);
  await prisma.authSession.create({
    data: { userId, tokenHash: hashToken(token), expiresAt },
  });
  return token;
}

export function sessionCookie(token: string, maxAgeSeconds: number) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    `Path=/`,
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (env.isProduction || isHttpsApp()) parts.push("Secure");
  return parts.join("; ");
}

export function setSessionCookie(headers: Headers, token: string) {
  headers.append(
    "set-cookie",
    sessionCookie(token, SESSION_TTL_HOURS * 60 * 60),
  );
}

export function clearSessionCookie(headers: Headers) {
  headers.append(
    "set-cookie",
    `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${env.isProduction || isHttpsApp() ? "; Secure" : ""}`,
  );
}

function parseCookies(header: string | null) {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(value);
  }
  return result;
}

export function getSessionToken(request: Request) {
  return parseCookies(request.headers.get("cookie"))[SESSION_COOKIE_NAME] || null;
}

export async function getSessionUser(request: Request): Promise<SessionUser | null> {
  const token = getSessionToken(request);
  if (!token) return null;
  const session = await prisma.authSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
  if (session.user.accountStatus !== "ACTIVE") return null;
  return toSessionUser(session.user);
}

export async function requireUser(request: Request): Promise<SessionUser> {
  const user = await getSessionUser(request);
  if (!user) throw new ApiError(401, "You must sign in to continue.", "UNAUTHENTICATED");
  return user;
}

export async function requireRole(request: Request, ...roles: Role[]): Promise<SessionUser> {
  const user = await requireUser(request);
  if (!roles.includes(user.role)) {
    throw new ApiError(403, "You do not have permission to perform this action.", "FORBIDDEN");
  }
  return user;
}

export function isAdminRole(role: Role) {
  return role === "UNIVERSITY_ADMIN" || role === "SUPER_ADMIN";
}

export function canManageAllCourses(role: Role) {
  return isAdminRole(role);
}
