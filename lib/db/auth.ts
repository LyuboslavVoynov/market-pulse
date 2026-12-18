import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { cache } from "react";
import { databaseFetch, publicDatabaseConfig, sessionCookieOptions } from "./config";

export type AuthenticatedAccess = {
  mode: "authenticated";
  userId: string;
  email: string | null;
  client: SupabaseClient;
};

export type Access = AuthenticatedAccess | { mode: "local" | "unauthenticated" | "unconfigured" };

export async function serverDatabaseClient() {
  const config = publicDatabaseConfig();
  if (config.mode !== "configured") return null;
  const jar = await cookies();

  return createServerClient(config.url, config.key, {
    cookieOptions: sessionCookieOptions,
    global: { fetch: databaseFetch },
    cookies: {
      getAll: () => jar.getAll(),
      setAll(items) {
        try {
          for (const { name, value, options } of items) jar.set(name, value, options);
        } catch {
          // Server Components cannot set cookies. The session proxy writes refreshes first.
        }
      },
    },
  });
}

export const getAccess = cache(async (): Promise<Access> => {
  const config = publicDatabaseConfig();
  if (config.mode !== "configured") return { mode: config.mode };
  const client = await serverDatabaseClient();
  if (!client) return { mode: "unconfigured" };

  const { data, error } = await client.auth.getClaims();
  const claims = data?.claims;
  if (error || typeof claims?.sub !== "string" || claims.role !== "authenticated") {
    return { mode: "unauthenticated" };
  }

  return {
    mode: "authenticated",
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    client,
  };
});
