import mongoose from "mongoose";

/**
 * One connection per mongoose instance. The promise is cached on the mongoose module object
 * itself (not a module-level variable): Next.js dev hot-reloads our modules but keeps the
 * external `mongoose` module, and if a bundler ever ends up with two mongoose copies, each one
 * still connects itself instead of reusing the other's promise (which caused "buffering timed
 * out" errors). A dropped connection (readyState 0) triggers a reconnect.
 */
type WithConn = typeof mongoose & { __skinscanConn?: Promise<typeof mongoose> };

export function connectDb(uri = process.env.MONGODB_URI): Promise<typeof mongoose> {
  const m = mongoose as WithConn;
  if (m.__skinscanConn && m.connection.readyState !== 0) return m.__skinscanConn;
  if (!uri) throw new Error("MONGODB_URI is not set");
  m.__skinscanConn = m
    .connect(uri, {
      // Build indexes automatically in dev; in production run `pnpm db:sync-indexes` on deploy.
      autoIndex: process.env.NODE_ENV !== "production",
      serverSelectionTimeoutMS: 5_000,
    })
    .catch((err: unknown) => {
      m.__skinscanConn = undefined; // allow a retry on the next call
      throw err;
    });
  return m.__skinscanConn;
}

export async function disconnectDb(): Promise<void> {
  (mongoose as WithConn).__skinscanConn = undefined;
  await mongoose.disconnect();
}

export async function pingDb(): Promise<boolean> {
  try {
    const conn = await connectDb();
    const res = await conn.connection.db?.admin().ping();
    return res?.ok === 1;
  } catch {
    return false;
  }
}
