import "server-only";
import { getDb } from "./db";

export function requireDb() {
  const db = getDb();
  if (!db) {
    throw new DbNotConfigured(
      "The Flip Log needs Supabase. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local (see README) and restart.",
    );
  }
  return db;
}

export class DbNotConfigured extends Error {}

export function dbError(err: unknown) {
  if (err instanceof DbNotConfigured) return Response.json({ error: err.message, code: "no_db" }, { status: 503 });
  const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
  console.error(err);
  if (/relation .*flips.* does not exist|Could not find the table/i.test(msg))
    return Response.json({ error: "Database tables are missing. Run supabase/schema.sql in the Supabase SQL Editor." }, { status: 500 });
  return Response.json({ error: `Database error: ${msg}` }, { status: 500 });
}
