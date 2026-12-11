import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null | undefined;

/**
 * Server-side Supabase client, or null when Supabase isn't configured yet.
 * Uses the service role key, which must NEVER be sent to the browser. The
 * password gate in src/proxy.ts is what protects these routes.
 */
export function getDb(): SupabaseClient | null {
  if (client !== undefined) return client;
  // Accept the URL with or without the "/rest/v1/" suffix the Supabase dashboard shows.
  const url = process.env.SUPABASE_URL?.trim().replace(/\/rest\/v1\/?$/, "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  client = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  return client;
}
