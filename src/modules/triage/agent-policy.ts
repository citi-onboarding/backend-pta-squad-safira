// Limits and retry rules of the triage agent (US-023, IA-05), in one place.
// Every value and rule marked PROVISIONAL was set by the requester and may
// change after the PM or the real-model measurement (ADR-0004).

/** PROVISIONAL: time limit of one model call. */
export const CALL_TIMEOUT_MS = 20_000;
/** PROVISIONAL: time budget for all model calls of one document. */
export const DOCUMENT_BUDGET_MS = 60_000;
/** PROVISIONAL: output tokens of one model call. */
export const MAX_TOKENS = 16_000;
/** Lookup rounds allowed in one structured call, refused tools included. */
export const MAX_LOOKUP_ROUNDS = 5;
/** PROVISIONAL: wait before the new attempt when no Retry-After is sent. */
export const PROVIDER_RETRY_DELAY_MS = 1_000;

export type ProviderFailure =
  "REJECTED" | "RATE_LIMITED" | "SERVER_UNAVAILABLE" | "OTHER";

function statusOf(error: unknown): number | undefined {
  return error instanceof Error &&
    "status" in error &&
    typeof error.status === "number"
    ? error.status
    : undefined;
}

/**
 * PROVISIONAL: rate limits (429) and server errors (5xx, overload included)
 * get one new attempt; 400 and 413 are final; anything else is not retried.
 */
export function providerFailure(error: unknown): ProviderFailure {
  const status = statusOf(error);
  if (status === 400 || status === 413) return "REJECTED";
  if (status === 429) return "RATE_LIMITED";
  return status !== undefined && status >= 500 ? "SERVER_UNAVAILABLE" : "OTHER";
}

/**
 * PROVISIONAL: only a server error or overload left after the new attempt
 * reaches the fallback model. A rate limit (429) is an account limit, so it
 * never does; neither does a timeout or an answer outside the schema. Once the
 * fallback is used, the rest of the document stays on it.
 */
export function usesFallbackModel(failure: ProviderFailure): boolean {
  return failure === "SERVER_UNAVAILABLE";
}

/** The Retry-After header in seconds, as the API sends it, or the default. */
export function retryDelayMs(error: unknown): number {
  const headers =
    error instanceof Error && "headers" in error ? error.headers : undefined;
  const value =
    headers instanceof Headers ? headers.get("retry-after") : undefined;
  const seconds = value ? Number(value) : Number.NaN;
  return Number.isFinite(seconds) && seconds >= 0
    ? seconds * 1_000
    : PROVIDER_RETRY_DELAY_MS;
}

/** PROVISIONAL (PM to confirm): a lookup records the value the model sent. */
export function recordedLookupInput(
  input: Record<string, string>,
): Record<string, string> {
  return input;
}

export function recordedToolName(name: string): string {
  // The model invents this text. Cut by code point, never inside a pair.
  return Array.from(name).slice(0, 100).join("");
}

/**
 * PROVISIONAL: the execution records the model of the last completed call (a
 * call that reported token usage).
 */
export function recordedModel(
  calls: readonly { model: string; usage: object | null }[],
): string | null {
  return calls.findLast(({ usage }) => usage !== null)?.model ?? null;
}

/**
 * PROVISIONAL: one completed call whose model has no checked price makes the
 * cost of the whole execution null, so a partial cost is never recorded. With
 * no completed call there is no cost either.
 */
export function totalCost(costs: readonly (number | null)[]): number | null {
  let total = 0;
  for (const cost of costs) {
    if (cost === null) return null;
    total += cost;
  }
  return costs.length === 0 ? null : total;
}
