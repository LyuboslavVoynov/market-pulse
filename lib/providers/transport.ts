import type { ProviderHealth } from "./types";

type FailureKind = "authorization" | "quota" | "response" | "network" | "server";
export class ProviderError extends Error {
  readonly kind: FailureKind;

  constructor(kind: FailureKind, message: string) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
  }
}

export function failureMessage(error: unknown): string {
  return error instanceof ProviderError ? error.message : "Provider response could not be validated.";
}

interface TransportOptions {
  provider: string;
  minuteBudget: number;
  dailyBudget?: number;
  timeoutMs?: number;
  retries?: number;
}

export function createTransport(options: TransportOptions) {
  const attempts: number[] = [];
  let requestCount = 0;
  let failedRequests = 0;
  let consecutiveNetworkFailures = 0;
  let retryAfter = 0;
  let lastSuccess: string | null = null;
  let lastFailure: string | undefined;
  let utcDay = -1;
  let dailyRequests = 0;

  function updateBudget(now: number) {
    while (attempts.length > 0 && attempts[0] <= now - 60_000) attempts.shift();
    const nextDay = Math.floor(now / 86_400_000);
    if (nextDay !== utcDay) {
      utcDay = nextDay;
      dailyRequests = 0;
    }
  }

  function reserve() {
    const now = Date.now();
    updateBudget(now);
    if (now < retryAfter) throw new ProviderError("quota", "Provider cooldown is active.");
    if (attempts.length >= options.minuteBudget) {
      throw new ProviderError("quota", "Local per-minute request budget exhausted.");
    }
    if (options.dailyBudget !== undefined && dailyRequests >= options.dailyBudget) {
      throw new ProviderError("quota", "Local daily request budget exhausted.");
    }
    attempts.push(now);
    dailyRequests += 1;
    requestCount += 1;
  }

  async function get<T>(url: URL, decode: (body: unknown) => T, headers?: HeadersInit): Promise<T> {
    for (let retry = 0;; retry += 1) {
      reserve();
      try {
        const response = await fetch(url, {
          headers,
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(options.timeoutMs ?? 6_000),
        });
        if (!response.ok) {
          if (response.status === 429) {
            const header = response.headers.get("retry-after");
            const retrySeconds = header ? Number(header) : Number.NaN;
            const retryDate = header ? Date.parse(header) : Number.NaN;
            const wait = Number.isFinite(retrySeconds) ? retrySeconds * 1000 : retryDate - Date.now();
            const cooldown = Number.isFinite(wait) ? Math.max(1000, wait) : 60_000;
            retryAfter = Math.max(retryAfter, Date.now() + cooldown);
            throw new ProviderError("quota", "Provider rate limit reached.");
          }
          if (response.status === 401 || response.status === 403) {
            throw new ProviderError("authorization", "Provider denied access. Check credentials and entitlement.");
          }
          if (response.status >= 500) throw new ProviderError("server", "Provider is temporarily unavailable.");
          throw new ProviderError("response", `Provider rejected the request (HTTP ${response.status}).`);
        }
        let body: unknown;
        try {
          body = await response.json();
        } catch {
          throw new ProviderError("response", "Provider returned invalid JSON.");
        }
        const result = decode(body);
        consecutiveNetworkFailures = 0;
        lastSuccess = new Date().toISOString();
        lastFailure = undefined;
        return result;
      } catch (error) {
        const failure = error instanceof ProviderError
          ? error
          : new ProviderError("network", "Provider request failed or timed out.");
        failedRequests += 1;
        lastFailure = failure.message;
        const transient = failure.kind === "network" || failure.kind === "server";
        if (transient) {
          consecutiveNetworkFailures += 1;
          if (consecutiveNetworkFailures >= 3) retryAfter = Math.max(retryAfter, Date.now() + 30_000);
        } else {
          consecutiveNetworkFailures = 0;
          if (failure.kind === "quota") retryAfter = Math.max(retryAfter, Date.now() + 60_000);
        }
        if (!transient || retry >= (options.retries ?? 1) || Date.now() < retryAfter) throw failure;
        await new Promise(resolve => setTimeout(resolve, 250 * 2 ** retry + Math.random() * 125));
      }
    }
  }

  function health(configured: boolean, missingMessage: string): ProviderHealth {
    const now = Date.now();
    updateBudget(now);
    const state = !configured ? "unconfigured"
      : now < retryAfter || (lastFailure && !lastSuccess) ? "unavailable"
        : lastFailure ? "partial"
          : lastSuccess ? "ok" : "idle";
    return {
      provider: options.provider,
      state,
      lastSuccess,
      requestCount,
      failedRequests,
      remainingMinuteBudget: configured ? Math.max(0, options.minuteBudget - attempts.length) : null,
      ...(options.dailyBudget === undefined ? {} : { remainingDailyBudget: Math.max(0, options.dailyBudget - dailyRequests) }),
      message: configured ? lastFailure : missingMessage,
    };
  }

  return { get, health };
}
