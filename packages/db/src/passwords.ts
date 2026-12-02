import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (
  pw: string,
  salt: Buffer,
  len: number,
  opts: { N: number },
) => Promise<Buffer>;
const N = 16384;
const SEP = "$";

/** Format: scrypt$N$salt(base64)$hash(base64) */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, 64, { N });
  return ["scrypt", String(N), salt.toString("base64"), hash.toString("base64")].join(SEP);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, salt, hash] = stored.split(SEP);
  if (algo !== "scrypt" || !n || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  if (expected.length === 0) return false;
  const actual = await scrypt(
    password.normalize("NFKC"),
    Buffer.from(salt, "base64"),
    expected.length,
    {
      N: Number(n),
    },
  );
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A well-formed hash that never matches; used to equalise timing for unknown users. */
export const DUMMY_PASSWORD_HASH = [
  "scrypt",
  "16384",
  "A".repeat(22) + "==",
  "A".repeat(86) + "==",
].join(SEP);
