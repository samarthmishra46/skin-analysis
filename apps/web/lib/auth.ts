/**
 * Dashboard auth: email + password (scrypt) with a signed, httpOnly JWT session cookie.
 * Small and auditable on purpose; can be swapped for Auth.js/Clerk behind `requireUser()`.
 */
import "server-only";
import { Brand, connectDb, User } from "@repo/db";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export { hashPassword, verifyPassword } from "@repo/db";

const COOKIE = "ss_session";
const MAX_AGE = 60 * 60 * 24 * 7;

function secretKey(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) {
    if (process.env.NODE_ENV === "production")
      throw new Error("AUTH_SECRET must be set (≥32 chars)");
    return new TextEncoder().encode("dev-only-auth-secret-not-for-production-use");
  }
  return new TextEncoder().encode(s);
}

export async function createSession(userId: string, brandId: string): Promise<void> {
  const token = await new SignJWT({ bid: brandId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secretKey());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

export async function readSession(): Promise<{ userId: string; brandId: string } | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    return payload.sub && typeof payload.bid === "string"
      ? { userId: payload.sub, brandId: payload.bid }
      : null;
  } catch {
    return null;
  }
}

/** Current user + active brand, or redirect to /login. */
export async function requireUser() {
  const session = await readSession();
  if (!session) redirect("/login");
  await connectDb();
  const user = await User.findById(session.userId).lean();
  const membership = user?.memberships.find((m) => String(m.brandId) === session.brandId);
  if (!user || !membership) redirect("/login");
  const brand = await Brand.findById(membership.brandId);
  if (!brand) redirect("/login");
  return { user, brand, role: membership.role as "owner" | "admin" | "viewer" };
}

export async function requireRole(min: "admin" | "owner") {
  const ctx = await requireUser();
  const rank = { viewer: 0, admin: 1, owner: 2 };
  if (rank[ctx.role] < rank[min]) throw new Error("You don't have permission to do that.");
  return ctx;
}

/** Platform staff only (knowledge base editing). */
export async function requirePlatformAdmin() {
  const ctx = await requireUser();
  if (!ctx.user.isPlatformAdmin) redirect("/dashboard");
  return ctx;
}
