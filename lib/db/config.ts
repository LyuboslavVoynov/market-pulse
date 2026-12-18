function supabaseUrl(raw: string) {
  try {
    const url = new URL(raw);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const validProtocol = url.protocol === "https:" || (url.protocol === "http:" && loopback);
    if (!validProtocol || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function legacyRole(key: string): string | null {
  try {
    const [, payload] = key.split(".");
    if (!payload) return null;
    const claims: { role?: unknown } = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof claims.role === "string" ? claims.role : null;
  } catch {
    return null;
  }
}

export function publicDatabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  if (!url && !publishable && !anon) {
    return { mode: process.env.NODE_ENV === "production" ? "unconfigured" : "local" } as const;
  }

  const normalizedUrl = supabaseUrl(url);
  const key = publishable || anon;
  const validKey = (publishable.startsWith("sb_publishable_") && publishable.length > 15) ||
    (!publishable && legacyRole(anon) === "anon");
  if (!normalizedUrl || !validKey) return { mode: "unconfigured" } as const;

  return { mode: "configured", url: normalizedUrl, key } as const;
}

export function serviceDatabaseConfig() {
  const url = supabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "");
  const secret = process.env.SUPABASE_SECRET_KEY?.trim() || "";
  const legacy = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (url && secret.startsWith("sb_secret_") && secret.length > 10) return { url, key: secret };
  if (url && !secret && legacyRole(legacy) === "service_role") return { url, key: legacy };
  return null;
}

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;

export const databaseFetch: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(8_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, cache: "no-store", redirect: "error", signal });
};
