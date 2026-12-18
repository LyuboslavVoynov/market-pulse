import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { databaseFetch, publicDatabaseConfig, sessionCookieOptions } from "./lib/db/config";

export async function proxy(request: NextRequest) {
  const settings = publicDatabaseConfig();
  let response = NextResponse.next({ request });
  if (settings.mode !== "configured") return response;

  const client = createServerClient(settings.url, settings.key, {
    cookieOptions: sessionCookieOptions,
    global: { fetch: databaseFetch },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items, headers) {
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value);
      },
    },
  });
  await client.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|api/admin/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
