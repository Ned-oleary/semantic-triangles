import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import {
  getSupabasePublishableKey,
  getSupabaseServiceRoleKey,
  getSupabaseUrl,
} from "./config";

const globalForSupabase = globalThis as unknown as {
  __semanticTrianglesSupabaseAdmin?: SupabaseClient | null;
  __semanticTrianglesSupabaseAdminKey?: string;
};

/**
 * Server-only Supabase client using the Service Role secret key.
 * Used for reading spoiler-protected solutions, writing server-verified
 * submissions, and serving the daily puzzle bank with full access.
 * Returns null when SUPABASE_SERVICE_ROLE_KEY is not configured.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();
  if (!url || !key) return null;

  const cacheKey = `${url}|${key.slice(0, 12)}`;
  if (
    globalForSupabase.__semanticTrianglesSupabaseAdmin &&
    globalForSupabase.__semanticTrianglesSupabaseAdminKey === cacheKey
  ) {
    return globalForSupabase.__semanticTrianglesSupabaseAdmin;
  }

  const client = createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  globalForSupabase.__semanticTrianglesSupabaseAdmin = client;
  globalForSupabase.__semanticTrianglesSupabaseAdminKey = cacheKey;
  return client;
}

/**
 * Cookie-aware Supabase SSR client for reading/refreshing the signed-in user
 * inside Next.js Route Handlers and Server Components.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  const url = getSupabaseUrl();
  const key = getSupabasePublishableKey();
  if (!url || !key) return null;

  const cookieStore = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a read-only Server Component context; proxy.ts handles refresh
        }
      },
    },
  });
}

/**
 * Returns the authenticated Supabase Auth user ID if signed in, or null for
 * anonymous play / unconfigured environments.
 */
export async function getCurrentUserId(): Promise<string | null> {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return null;
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return data.user.id;
  } catch {
    return null;
  }
}
