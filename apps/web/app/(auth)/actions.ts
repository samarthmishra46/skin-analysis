"use server";

import {
  ApiKey,
  Brand,
  connectDb,
  createApiKey,
  hitRateLimit,
  uniqueBrandSlug,
  User,
} from "@repo/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "@repo/db";
import { createSession, destroySession } from "@/lib/auth";
import { hashIp } from "@/lib/http";

export interface AuthState {
  error?: string;
  /** Echoed back so React's post-action form reset doesn't wipe what the user typed (never the password). */
  values?: { name?: string; brand?: string; email?: string };
}

const echo = (form: FormData): AuthState["values"] => ({
  name: String(form.get("name") ?? "").slice(0, 100),
  brand: String(form.get("brand") ?? "").slice(0, 100),
  email: String(form.get("email") ?? "").slice(0, 200),
});

async function ipKey() {
  const h = await headers();
  return hashIp(h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown");
}

const SignupSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100),
  brand: z.string().trim().min(2, "Enter your brand name").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(10, "Use at least 10 characters").max(200),
});

export async function signup(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = SignupSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message, values: echo(form) };
  await connectDb();
  if (!(await hitRateLimit(`signup:${await ipKey()}`, 10, 3600)).allowed)
    return { error: "Too many attempts. Try again later.", values: echo(form) };
  const { name, brand: brandName, email, password } = parsed.data;
  if (await User.exists({ email }))
    return { error: "An account with this email already exists.", values: echo(form) };

  const brand = await Brand.create({
    name: brandName,
    slug: await uniqueBrandSlug(brandName),
    platform: "API",
    widgetConfig: {
      accentColor: "#7c3aed",
      showSkinAge: false,
      tiers: ["core", "supporting", "optional"],
    },
  });
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!(await ApiKey.exists({ brandId: brand._id, type: "PUBLISHABLE" }))) {
    await createApiKey(brand._id, "PUBLISHABLE", {
      allowedOrigins: appUrl ? [appUrl] : [],
      label: "Default",
    });
  }
  const user = await User.create({
    email,
    name,
    passwordHash: await hashPassword(password),
    memberships: [{ brandId: brand._id, role: "owner" }],
  });
  await createSession(String(user._id), String(brand._id));
  redirect("/dashboard");
}

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export async function login(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = LoginSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Enter your email and password.", values: echo(form) };
  await connectDb();
  const key = await ipKey();
  if (!(await hitRateLimit(`login:${key}`, 20, 900)).allowed)
    return { error: "Too many attempts. Try again in a few minutes.", values: echo(form) };
  const user = await User.findOne({ email: parsed.data.email }).select("+passwordHash");
  // Same message and similar timing for unknown users and wrong passwords.
  const valid = user
    ? await verifyPassword(parsed.data.password, user.passwordHash)
    : await verifyPassword("x", DUMMY_PASSWORD_HASH);
  if (!user || !valid || !user.memberships[0])
    return { error: "Incorrect email or password.", values: echo(form) };
  user.lastLoginAt = new Date();
  await user.save();
  await createSession(String(user._id), String(user.memberships[0].brandId));
  redirect("/dashboard");
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/login");
}
