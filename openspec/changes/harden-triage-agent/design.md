## Context

See proposal.md for the motivation. The IA-02 agent loop lives in `src/modules/triage/triage.service.ts` (`runStructuredTurn` and `runDocumentTriageAgent`). It already rejects unknown tools by failing the whole turn, caps lookups at five rounds per structured call, and maps HTTP 400/413 to `PROVIDER_REJECTED_DOCUMENT` and every other error to `PROVIDER_UNAVAILABLE`. `ExecucaoAgente.custoEstimadoMicrodolares` exists and is always null. `TRIAGE_FALLBACK_MODEL` is parsed in `env.ts` and not used. The price table and `costOf` live in the IA-01 spike (`scripts/agent-spike/pricing.ts`), which `src` must not import.

## Goals / Non-Goals

**Goals:**

- Make every limit, retry, and fallback rule a named constant or a small function in one file, so the provisional choices can change without touching the loop.
- Keep the model client, the clock, the wait, and the deadline signal injectable, so every limit is tested without real time.
- Keep the HTTP contract unchanged.

**Non-Goals:**

- An execution history screen or endpoint.
- Streaming, batching, or prompt caching for the production agent.
- Running the real-model measurement (the requester runs it with credentials and PDFs kept outside the repository).

## Decisions

### One allowed-tool list

`allowed-tools.ts` holds each tool's name, description, and Zod argument schema. The request builder offers exactly these tools, and the loop checks the same object before running anything. The service keeps a handler per tool typed as `Record<AllowedToolName, ...>`, so adding `consultar_contratos` (S3T16) without a handler fails typecheck. A refused call returns a `tool_result` with `is_error: true`; the turn continues and counts toward the five rounds. An allowed tool with invalid arguments still records `ERRO` as in IA-02.

Alternative rejected: refusing by failing the whole turn (IA-02 behavior). US-023 asks for refusal and continuation, and failing the turn lets a document force an `ERRO` with one hidden instruction.

### One policy file for the provisional rules

`agent-policy.ts` holds the limits (`CALL_TIMEOUT_MS = 20_000`, `DOCUMENT_BUDGET_MS = 60_000`, `RETRY_DELAY_MS`, `MAX_TOKENS = 16_000`, `MAX_LOOKUP_ROUNDS = 5`) and the provisional decisions the card left to the requester and PM:

- which failures get a new attempt (schema failure: once; 429 and 5xx: once; 400, 413, `max_tokens`, sixth round, timeout: never);
- which failures use the fallback (5xx and overload after the provider retry; never 429, timeout, or invalid answer);
- that retries and the fallback call are counted per structured call (classification and extraction each);
- that once the fallback answered, the rest of the document uses the fallback model;
- what a lookup records as its input (the CNPJ or name the model sent);
- which model the execution records (the model of the last completed call).

The loop asks the policy and never hard-codes these choices.

### Clock, wait, and deadline injection

The agent receives `now()` in milliseconds, `wait(ms)`, and `deadline(ms)` returning an `AbortSignal`. Production uses `performance.now`, `timers/promises` `setTimeout`, and `AbortSignal.timeout`. Each call passes the signal and `timeout` to the SDK with `maxRetries: 0`, and races the call against the signal so a client that ignores the signal still stops. The budget starts when the agent starts and is checked before every call, including the provider new attempt (wait included).

Alternative rejected: the SDK's own retries. They cannot honor the document budget, cannot record the attempt, and would hide the 5xx needed to trigger the fallback.

### Schema retry

The new attempt continues the same conversation: the assistant answer, then a user message with the Zod issue paths and messages (or "not valid JSON"). Zod messages carry the rule, not the received value, so no document data is echoed into logs; the message goes only to the model. The contract refine (end date or duration) is part of the schema, so it is retried too.

### Usage, cost, and the execution record

Each completed call contributes its requested model and its token usage (`input`, `output`, `cacheWrite`, `cacheRead`). A call that reported no usage (a failed or abandoned one) counts as a call but adds no tokens or cost, so a timed-out call that the provider still bills is not in the estimate. The triage module's code, not the repository, computes `tokensEntrada` (input plus cache write plus cache read), `tokensSaida`, `tentativas` (every model call, failed ones included), `modelo`, and `custoEstimadoMicrodolares` (sum of `costOf` per call on the business date). If any call's model has no checked price, the cost is null and the service logs a warning with the document id. The repository writes the new columns in the same nested create as the document, which is one transaction.

`pricing.ts` and its test move with `git mv` to `src/modules/triage/`, and `TokenUsage` is defined there. The spike imports both from `src`, which is the allowed direction.

### Execution schema compatibility

`ferramentasChamadas` items accept the IA-02 shape (`nome`, `totalResultados`) and add optional `entrada`, `codigos`, and `recusada`. The new execution fields are nullable in the schema, so rows written before the migrations, where all of them are null, parse.

### Migration

`<timestamp>_add_agent_run_details` adds `modelo TEXT NULL`, `tentativas INTEGER NOT NULL DEFAULT 1`, `tokensEntrada INTEGER NULL`, `tokensSaida INTEGER NULL`. `20261209130000_allow_unknown_agent_run_attempts` then drops the default and the NOT NULL of `tentativas` and sets to null the 1 that the first migration wrote on existing rows (`tentativas` 1 with no model and no input tokens). Both are meant to be deployed together; a database where IA-05 already ran between them also loses the count of a run whose only call failed. Neither removes a column or a table; rollback is a forward migration that drops the columns.

### Image injection test

`scripts/agent-spike/synthetic-pdf.ts` gains a builder that draws ASCII lines into an uncompressed grayscale image with a small bitmap font, so the PDF has no text layer. The test lives under `scripts/agent-spike/` because `src` must not import from `scripts`; it runs the production storage check and agent with a fake model client.

## Risks / Trade-offs

- [The lookup input is a CNPJ or company name read from the document, which can identify a sole trader] → recorded only in the execution JSON, never logged; the choice is isolated in one policy function for the PM to confirm.
- [Switching to the fallback mid-conversation sends earlier assistant turns from another model] → the request carries no thinking blocks; the fallback receives plain text and tool blocks.
- [A partial cost would mislead] → any unpriced call nulls the whole cost.
- [Real latency unknown] → ADR-0004 gains a measurement section with an empty table for the requester to fill.
- [The `document-triage` base spec is still in unarchived changes] → this delta must be archived after `add-document-triage`.

## Migration Plan

Deploy the additive migration with the code. Old rows keep working. Rollback: deploy the previous image; the new columns are ignored.
