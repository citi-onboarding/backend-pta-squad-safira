## Why

US-023 requires that neither a malicious document nor a model fault can cause harm, and that every agent run is bounded in time, tokens, and cost (PRD risk 12.1, triage NFR under 60 s). The IA-02 agent (S3T03) records an `ERRO` on the first bad answer or provider failure, has no per-call or per-document time limit, never uses `TRIAGE_FALLBACK_MODEL`, and records neither the model, the number of calls, the tokens, nor the cost of a run.

## What Changes

- One list of allowed tools, used both to offer tools to the model and to refuse anything else. A request for any other tool runs nothing, returns an error result to the model, and is recorded with `recusada: true`; the turn continues within the five-round limit.
- Each recorded lookup keeps its input and a summary of its output (result count and customer codes), without personal data beyond the looked-up value. Older records with only `nome` and `totalResultados` remain readable.
- A model answer outside its schema gets one new attempt that carries the validation error; a second failure records `ERRO`. HTTP 429 and 5xx get one new attempt after a short wait that honors `Retry-After` within the time budget. HTTP 400 and 413, a truncated answer (`max_tokens`), and a sixth lookup round are not retried. **BREAKING** for the IA-02 scenarios that said "without an automatic retry" for invalid answers.
- Limits: 20 s per model call, 16,000 output tokens per call (unchanged), and a 60 s budget per document checked before every call. Exceeding a limit records `ERRO`.
- After the retry, a primary model that is still unavailable (5xx or overload) gets one call to `TRIAGE_FALLBACK_MODEL`. Timeouts and invalid answers never use the fallback.
- Every `ExecucaoAgente` records the model that answered last, the number of model calls, input and output tokens summed over all calls, and the estimated cost in microdollars. A model without a checked price records a null cost and a warning, without failing the triage.
- The checked price table moves from the IA-01 spike to the triage module; the spike imports it from there.
- No new HTTP field. The `passos.acao` description lists the new steps; `openapi.json` is regenerated.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `document-triage`: the classification, safety, and provider-failure requirement changes its retry behavior and adds tool refusal; the execution-record requirement adds the model, calls, tokens, and cost; a new requirement bounds each run in time and tokens and defines the fallback model.

## Impact

- **API:** no new field and no new status code. The `passos.acao` description changes; `openapi.json` is regenerated from the schemas.
- **Database:** additive migration on `ExecucaoAgente` (`modelo`, `tentativas`, `tokensEntrada`, `tokensSaida`). `custoEstimadoMicrodolares` already exists and is now filled.
- **Security:** RN-10 and RN-19 are enforced in code, not only in the prompt: tools outside the list never run. Logs keep only the document id and the failure code.
- **Observability:** each run records duration, model, calls, tokens, and cost; provider failures, timeouts, and a missing price log a warning with the document id only.
- **Business:** a single PDF costs at most two structured calls with one retry each plus one fallback call, inside 60 s.
- **Documentation:** ADR-0004 gains a measurement section to fill with real-model results; `docs/changes/harden-triage-agent.md`.
- **Out of scope:** an execution history screen; new product, credit, or receivable tools (S3T10, S3T16); changing the provisional limits; running the measurement with the real model.
