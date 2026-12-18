import { timingSafeEqual } from "node:crypto";

const windows = new Map<string, { expires: number; used: number }>();

export function allowRequest(key: string, limit: number, now = Date.now()) {
  if (windows.size >= 1024) {
    for (const [id, window] of windows) if (window.expires <= now) windows.delete(id);
    if (windows.size >= 1024 && !windows.has(key)) return false;
  }
  let window = windows.get(key);
  if (!window || window.expires <= now) {
    window = { expires: now + 60_000, used: 0 };
    windows.set(key, window);
  }
  if (window.used >= limit) return false;
  window.used++;
  return true;
}

export function validCronSecret(header: string | null, secret = process.env.CRON_SECRET) {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const left = Buffer.from(header.slice(7));
  const right = Buffer.from(secret);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function sameOrigin(request: Request) {
  const incoming = request.headers.get("origin");
  if (!incoming) return false;
  const target = new URL(request.url);
  if (incoming === target.origin) return true;
  try {
    const configured = process.env.NEXT_PUBLIC_APP_URL;
    if (configured && incoming === new URL(configured).origin) return true;
  } catch {
    // Continue to the loopback check when no valid canonical URL is configured.
  }
  if (process.env.NODE_ENV === "production") return false;

  // Next can normalize the loopback hostname while the browser retains the requested Host.
  const loopback = ["localhost", "127.0.0.1", "[::1]"];
  try {
    const browser = new URL(incoming);
    return browser.origin === incoming && browser.host === request.headers.get("host")
      && browser.protocol === target.protocol && browser.port === target.port
      && loopback.includes(browser.hostname) && loopback.includes(target.hostname);
  } catch {
    return false;
  }
}

export async function limitedBody(request: Request, maxBytes: number) {
  const claimed = Number(request.headers.get("content-length") ?? 0);
  if (!request.body || !Number.isSafeInteger(claimed) || claimed < 0 || claimed > maxBytes || request.signal.aborted) return null;
  const reader = request.body.getReader();
  const deadline = AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]);
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  deadline.addEventListener("abort", cancel, { once: true });
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (deadline.aborted) return null;
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        cancel();
        return null;
      }
      parts.push(value);
    }
    return claimed === 0 || claimed === bytes ? Buffer.concat(parts, bytes) : null;
  } catch {
    return null;
  } finally {
    deadline.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

export function mediaType(request: Request) {
  return request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
}
