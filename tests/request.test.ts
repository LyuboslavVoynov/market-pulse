import { afterEach, describe, expect, it, vi } from "vitest";
import { allowRequest, limitedBody, mediaType, sameOrigin, validCronSecret } from "../lib/services/request";

afterEach(() => vi.unstubAllEnvs());

describe("workspace request guards", () => {
  it("accepts the request origin and configured app origin for writes", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://marketpulse.example.test");
    const request = (origin?: string) => new Request("https://host.example.test/auth/sign-out", {
      headers: origin ? { origin } : {},
    });
    expect(sameOrigin(request("https://host.example.test"))).toBe(true);
    expect(sameOrigin(request("https://marketpulse.example.test"))).toBe(true);
    expect(sameOrigin(request("https://other.example.test"))).toBe(false);
    expect(sameOrigin(request())).toBe(false);
  });

  it("recognizes the browser's loopback host only in development", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    const request = new Request("http://localhost:3017/auth/sign-out", {
      headers: { host: "127.0.0.1:3017", origin: "http://127.0.0.1:3017" },
    });
    vi.stubEnv("NODE_ENV", "development");
    expect(sameOrigin(request)).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(sameOrigin(request)).toBe(false);
  });

  it("requires the job credential and resets request capacity after the interval", () => {
    expect(validCronSecret(null, "test-value")).toBe(false);
    expect(validCronSecret("Bearer test-value", "")).toBe(false);
    expect(validCronSecret("Bearer test-Value", "test-value")).toBe(false);
    expect(validCronSecret("Bearer test-value", "test-value")).toBe(true);
    expect(allowRequest("request-guard-test", 2, 1_000)).toBe(true);
    expect(allowRequest("request-guard-test", 2, 1_001)).toBe(true);
    expect(allowRequest("request-guard-test", 2, 1_002)).toBe(false);
    expect(allowRequest("request-guard-test", 2, 61_000)).toBe(true);
  });

  it("checks the actual body size, including bodies without a Content-Length", async () => {
    const request = new Request("https://marketpulse.example.test/api/cds/import", {
      method: "POST", body: "id,action", headers: { "Content-Type": "Text/CSV; charset=UTF-8" },
    });
    expect(mediaType(request)).toBe("text/csv");
    expect((await limitedBody(request, 10))?.toString()).toBe("id,action");

    const oversized = new Request(request.url, { method: "POST", body: "id,action" });
    expect(await limitedBody(oversized, 8)).toBeNull();
  });

  it("discards a body read when the client disconnects", async () => {
    const controller = new AbortController();
    const body = new ReadableStream<Uint8Array>();
    const request = new Request("https://marketpulse.example.test/api/cds/import", {
      method: "POST", body, signal: controller.signal, duplex: "half",
    } as RequestInit & { duplex: "half" });
    const result = limitedBody(request, 100);
    controller.abort();
    expect(await result).toBeNull();
  });
});
