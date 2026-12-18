import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicDatabaseConfig, serviceDatabaseConfig } from "../lib/db/config";

const demoPublishable = "sb_publishable_example";
const demoSecret = "sb_secret_example";
const projectUrl = "https://marketpulse.example.supabase.co";
const jwtWithRole = (role: string) => `header.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.signature`;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  vi.stubEnv("SUPABASE_SECRET_KEY", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
});

afterEach(() => vi.unstubAllEnvs());

describe("Supabase configuration", () => {
  it("allows setup mode during development, and closes access in production", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(publicDatabaseConfig()).toEqual({ mode: "local" });
    vi.stubEnv("NODE_ENV", "production");
    expect(publicDatabaseConfig()).toEqual({ mode: "unconfigured" });
  });

  it("requires complete configuration and keeps privileged keys out of the session client", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", projectUrl);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", demoSecret);
    expect(publicDatabaseConfig()).toEqual({ mode: "unconfigured" });

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", demoPublishable);
    vi.stubEnv("SUPABASE_SECRET_KEY", demoSecret);
    expect(publicDatabaseConfig()).toEqual({ mode: "configured", url: projectUrl, key: demoPublishable });
    expect(serviceDatabaseConfig()).toEqual({ url: projectUrl, key: demoSecret });
  });

  it("classifies legacy anon and service-role tokens by role", () => {
    const anon = jwtWithRole("anon");
    const service = jwtWithRole("service_role");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", projectUrl);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", service);
    expect(publicDatabaseConfig()).toEqual({ mode: "unconfigured" });
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anon);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", service);
    expect(publicDatabaseConfig()).toEqual({ mode: "configured", url: projectUrl, key: anon });
    expect(serviceDatabaseConfig()).toEqual({ url: projectUrl, key: service });
  });

  it("accepts local HTTP for the Supabase CLI and requires HTTPS elsewhere", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", demoPublishable);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://project.example.com");
    expect(publicDatabaseConfig()).toEqual({ mode: "unconfigured" });
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    expect(publicDatabaseConfig().mode).toBe("configured");
  });
});
