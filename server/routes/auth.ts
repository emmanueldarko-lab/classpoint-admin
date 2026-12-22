import { prisma } from "../db.js";
import {
  createSession,
  getSessionToken,
  getSessionUser,
  hashPassword,
  hashToken,
  newToken,
  setSessionCookie,
  clearSessionCookie,
  toSessionUser,
  verifyPassword,
} from "../auth.js";
import { env } from "../env.js";
import { audit } from "../audit.js";
import { enforceRateLimit } from "../rate-limit.js";
import { ApiError, ok } from "../responses.js";
import { readJson, schemas, parse } from "../validation.js";
import { getClientIp } from "../request.js";
import {
  PASSWORD_RESET_TTL_MINUTES,
  RATE_LIMITS,
  SESSION_TTL_HOURS,
} from "../../shared/constants.js";

export async function handleAuthRoutes(request: Request, path: string, method: string) {
  if (path === "/api/auth/me" && method === "GET") {
    const user = await getSessionUser(request);
    if (!user) throw new ApiError(401, "You must sign in to continue.", "UNAUTHENTICATED");
    return ok(user);
  }

  if (path === "/api/auth/register" && method === "POST") {
    await enforceRateLimit("register", getClientIp(request), RATE_LIMITS.register.limit, RATE_LIMITS.register.windowMs);
    const body = parse(schemas.register, await readJson(request));
    const existing = await prisma.user.findFirst({
      where: { OR: [{ studentId: body.studentId }, { email: body.email }] },
    });
    if (existing) {
      throw new ApiError(409, existing.studentId === body.studentId ? "That student ID is already registered." : "That email address is already registered.", "DUPLICATE_ACCOUNT");
    }
    const user = await prisma.user.create({
      data: {
        fullName: body.fullName,
        studentId: body.studentId,
        email: body.email,
        passwordHash: await hashPassword(body.password),
        departmentId: body.departmentId || null,
        programme: body.programme || null,
        level: body.level || null,
        academicYear: body.academicYear || null,
        role: "STUDENT",
      },
    });
    await audit(user.id, "USER_REGISTERED", "user", user.id);
    const token = await createSession(user.id);
    const response = ok(toSessionUser(user), 201);
    setSessionCookie(response.headers, token);
    return response;
  }

  if (path === "/api/auth/login" && method === "POST") {
    const body = parse(schemas.login, await readJson(request));
    await enforceRateLimit("login", `${getClientIp(request)}:${body.email}`, RATE_LIMITS.login.limit, RATE_LIMITS.login.windowMs);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      throw new ApiError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
    }
    if (user.accountStatus !== "ACTIVE") {
      throw new ApiError(403, "This account is not active. Contact your administrator.", "ACCOUNT_INACTIVE");
    }
    const token = await createSession(user.id);
    await audit(user.id, "USER_LOGGED_IN", "user", user.id);
    const response = ok(toSessionUser(user));
    setSessionCookie(response.headers, token);
    return response;
  }

  if (path === "/api/auth/logout" && method === "POST") {
    const token = getSessionToken(request);
    const user = await getSessionUser(request);
    if (token) {
      await prisma.authSession.updateMany({
        where: { tokenHash: hashToken(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (user) await audit(user.id, "USER_LOGGED_OUT", "user", user.id);
    const response = ok({ loggedOut: true });
    clearSessionCookie(response.headers);
    return response;
  }

  if (path === "/api/auth/forgot-password" && method === "POST") {
    await enforceRateLimit("reset", getClientIp(request), RATE_LIMITS.resetRequest.limit, RATE_LIMITS.resetRequest.windowMs);
    const body = parse(schemas.forgotPassword, await readJson(request));
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    let devToken: string | null = null;
    if (user) {
      const token = newToken(32);
      devToken = token;
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000),
        },
      });
      const resetUrl = `${env.appUrl.replace(/\/+$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
      await audit(user.id, "PASSWORD_RESET_REQUESTED", "user", user.id);
      if (env.resetWebhookUrl) {
        const response = await fetch(env.resetWebhookUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(env.resetWebhookSecret ? { authorization: `Bearer ${env.resetWebhookSecret}` } : {}),
          },
          body: JSON.stringify({ email: user.email, resetUrl, token }),
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw new ApiError(502, "The password reset delivery service is unavailable.", "RESET_DELIVERY_FAILED");
      }
    }
    return ok({
      message: "If that email address is registered, a reset link has been prepared.",
      ...(env.isProduction ? {} : { devToken }),
    });
  }

  if (path === "/api/auth/reset-password" && method === "POST") {
    const body = parse(schemas.resetPassword, await readJson(request));
    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(body.token) },
    });
    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new ApiError(400, "This reset link is invalid or has expired.", "INVALID_RESET_TOKEN");
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { passwordHash: await hashPassword(body.password) } }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.authSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await audit(record.userId, "PASSWORD_RESET_COMPLETED", "user", record.userId);
    return ok({ message: "Password updated. Please sign in again." });
  }

  if (path === "/api/auth/change-password" && method === "POST") {
    const user = await getSessionUser(request);
    if (!user) throw new ApiError(401, "You must sign in to continue.", "UNAUTHENTICATED");
    const body = parse(schemas.passwordChange, await readJson(request));
    const record = await prisma.user.findUnique({ where: { id: user.id } });
    if (!record || !(await verifyPassword(body.currentPassword, record.passwordHash))) {
      throw new ApiError(400, "Your current password is incorrect.", "INVALID_PASSWORD");
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(body.newPassword) },
    });
    await audit(user.id, "PASSWORD_CHANGED", "user", user.id);
    return ok({ message: "Password updated successfully." });
  }

  return null;
}
