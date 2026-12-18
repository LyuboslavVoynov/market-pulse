import { createClient } from "@supabase/supabase-js";
import { databaseFetch, serviceDatabaseConfig } from "./config";

export function administratorDatabaseClient() {
  const settings = serviceDatabaseConfig();
  if (!settings) return null;

  return createClient(settings.url, settings.key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: databaseFetch },
  });
}
