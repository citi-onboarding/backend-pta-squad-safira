import type {
  ClassificationRequestInput,
  TriageRequestInput,
} from "../../../src/modules/triage/triage-request.js";

export type ProviderName = "anthropic" | "gemini";

/** Tokens billed at each rate, whatever the provider calls them. */
export interface TokenUsage {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export interface ProviderResponse {
  parsed_output: unknown;
  /** True only when the model finished normally (not refused or truncated). */
  completed: boolean;
  stopReason: string | null;
  usage: TokenUsage;
}

export interface TriageProvider {
  triage(input: TriageRequestInput): Promise<ProviderResponse>;
  classify(input: ClassificationRequestInput): Promise<ProviderResponse>;
}

export interface ProviderInfo {
  keyVariable: string;
  defaultModels: readonly string[];
}

export const PROVIDERS: Record<ProviderName, ProviderInfo> = {
  anthropic: {
    keyVariable: "ANTHROPIC_API_KEY",
    defaultModels: ["claude-haiku-5-5", "claude-sonnet-5-5"],
  },
  gemini: {
    keyVariable: "GEMINI_API_KEY",
    defaultModels: ["gemini-3.8-flash"],
  },
};

export const PROVIDER_NAMES = Object.keys(PROVIDERS) as ProviderName[];

/** Reads `AGENT_SPIKE_PROVIDER`; missing or empty means no provider selected. */
export function parseProvider(
  value: string | undefined,
): ProviderName | undefined {
  if (value === undefined || value === "") return undefined;
  const provider = PROVIDER_NAMES.find((name) => name === value);
  if (!provider) {
    throw new Error(`Unknown AGENT_SPIKE_PROVIDER: ${value}`);
  }
  return provider;
}

/** True when an SDK error carries the given HTTP status. */
function hasStatus(error: unknown, status: number): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    error.status === status
  );
}

/** True when an SDK error is an HTTP 429 rate limit. */
export function isRateLimited(error: unknown): boolean {
  return hasStatus(error, 429);
}

/** True when an SDK error is an HTTP 503 (service temporarily unavailable). */
export function isUnavailable(error: unknown): boolean {
  return hasStatus(error, 503);
}

/**
 * True when the API refused the request itself (HTTP 400 or 413, for example
 * a PDF above its size limit): sending it again cannot succeed.
 */
export function isRejectedRequest(error: unknown): boolean {
  return hasStatus(error, 400) || hasStatus(error, 413);
}

/** The model's text as JSON, or null when it is not JSON (an invalid answer). */
export function parseJsonOrNull(text: string | undefined): unknown {
  if (text === undefined) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
