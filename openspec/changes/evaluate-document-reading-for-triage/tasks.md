## 1. SDD

- [x] 1.1 Read the answer key, the reference lists, and confirm the 18 sample PDFs.
- [x] 1.2 Resolve pending decisions with the requester (proposal + ADR, `unpdf`, optional key, reference lists from materials, alert categories, registry-derived alerts and notice deadline in deterministic code, dependency versions).
- [x] 1.3 Check model IDs and prices on the official documentation (2026-11-25).
- [x] 1.4 Write proposal, `document-triage` and `triage-accuracy-evaluation` delta specs, and design.
- [x] 1.5 Requester reviews the planning artifacts and the per-alert category mapping.
- [x] 1.6 Run `pnpm spec:validate`.

## 2. Red

- [x] 2.1 Install `@anthropic-ai/sdk@1.12.0` and `unpdf@1.9.1` as exact dev dependencies.
- [x] 2.2 Developer writes failing tests for the model key configuration and its log redaction.
- [x] 2.3 Developer writes failing tests for the order and contract proposal contracts and the alert categories.
- [x] 2.4 Developer writes failing tests for the notice deadline (RN-11).
- [x] 2.5 Developer writes failing tests for the request builder: no tools, role instructions, delimited text, closing-delimiter neutralization, PDF document block (RN-19 read-only role, RN-10 document instructions never followed).
- [x] 2.6 Developer writes failing tests for extraction classification, answer-key loading, order and contract scoring, cost from usage, and the dry run, using fake responses and fixtures only.
- [x] 2.7 Run the narrow test files and record the failing output as Red evidence.

## 3. Green

- [x] 3.1 Implement the environment variable and redaction.
- [x] 3.2 Implement schemas, notice deadline, and request builder in `src/modules/triage/`.
- [x] 3.3 Implement extraction classification, answer-key loader, grader, pricing, and the dry-run runner in `scripts/agent-spike/`.
- [x] 3.4 Run the narrow test files and record the passing output as Green evidence.
- [x] 3.5 Term stated as a duration (CF-2025-019, Ipojuca, option 1): the model reports `vigencia_meses` and `data_base_vigencia` and code computes the end as base + N months − 1 day (`src/modules/triage/term-end.ts`, used by the grader for the end and the notice deadline). Implemented with its tests in the WIP commit `20370bb`, so no separate Red/Green evidence exists for it; on 2026-11-26 `npx vitest run src/modules/triage scripts/agent-spike` passed (9 files, 109 tests). The "− 1 day" reading is an assumption to confirm with the client (see proposal.md and `docs/agent/spike-resultados.md`).

## 4. Refactor

- [x] 4.1 Simplify without changing behavior. Done on 2026-11-28: `jobFile` and `NO_USAGE` remove duplication in the runner, and the proposal is computed once.
- [x] 4.2 Re-run the tests and record the output as Refactor evidence. `npx vitest run scripts/agent-spike src/modules/triage` passed (159 tests); typecheck and lint clean.

## 5. Spike results without the API

- [x] 5.1 Run approach A extraction on the 18 PDFs and record each class in `docs/agent/spike-resultados.md`.
- [x] 5.2 Run `run.ts` in dry-run mode and record the planned request count.
- [x] 5.3 Draft `docs/agent/spike-resultados.md` and `docs/adr/0004-document-reading-approach-for-triage.md` with empty model tables.

## 6. Consolidation

- [x] 6.1 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, and `pnpm build`. 2026-11-28: all passed. Coverage is measured for `src/shared` only (`vitest.config.ts`): 99.45% statements, 93.81% branches, 100% functions and lines. `src/modules/triage` and `scripts/agent-spike` have tests but are outside the project's coverage scope.
- [x] 6.2 Run `pnpm spec:validate` (strict) and typecheck.
- [x] 6.3 Write `docs/changes/evaluate-document-reading-for-triage.md` from the template; keep the change active until the API run completes the ADR.

## 7. SDD — Gemini provider

- [x] 7.1 PM authorizes running the spike with Gemini while the Anthropic key is pending (fictitious data).
- [x] 7.2 Check the Gemini Flash model ID, PDF support, and prices on the official pages (2026-11-27): `gemini-3.8-flash`, $0.75 / $3.75 through 2026-12-31, $1.50 / $7.50 from 2027-01-01.
- [x] 7.3 Resolve decisions with the requester: `AGENT_SPIKE_PROVIDER` read only by the spike and required to execute; cost in integer microdollars rounded per request for both providers; Gemini prices recorded with their periods.
- [x] 7.4 Update proposal, design, and the `document-triage` and `triage-accuracy-evaluation` delta specs.
- [x] 7.5 Run `pnpm spec:validate`.

## 8. Red — Gemini provider

- [x] 8.1 Install `@google/genai@3.6.1` as an exact dev dependency.
- [x] 8.2 Developer writes failing tests for `GEMINI_API_KEY` configuration and its log redaction.
- [x] 8.3 Developer writes failing tests for cost in microdollars: Claude scenarios converted, Gemini periods by run date, thinking and cached tokens, rounding, and unpriced model or date.
- [x] 8.4 Developer writes failing tests for the Gemini request: same instructions, reference lists, and document content as the Anthropic request, PDF as inline data, JSON schema output, no tools.
- [x] 8.5 Developer writes failing tests for both adapters' response mapping (completed flag, parsed output, usage) with fake SDK clients.
- [x] 8.6 Developer writes failing tests for provider selection in the runner: default models per provider, unknown provider, dry run per provider, execution without a provider or its key, provider and model on every result.
- [x] 8.7 Run the narrow test files and record the failing output as Red evidence.

## 9. Green — Gemini provider

- [x] 9.1 Implement `GEMINI_API_KEY` and its redaction; add it and `AGENT_SPIKE_PROVIDER` commented to `.env.example`.
- [x] 9.2 Implement price periods and microdollar cost in `pricing.ts`.
- [x] 9.3 Export the shared prompt pieces from `triage-request.ts` and implement the provider interface and both adapters in `scripts/agent-spike/providers/`.
- [x] 9.4 Wire provider selection into the runner and `run.ts`.
- [x] 9.5 Run the narrow test files and record the passing output as Green evidence.

## 10. Refactor — Gemini provider

- [x] 10.1 Simplify without changing behavior and re-run the tests as Refactor evidence.

## 11. Consolidation — Gemini provider

- [x] 11.1 Run `run.ts` in dry-run mode for each provider and record the planned request counts (no API call).
- [x] 11.2 Label Gemini results as provisional in `docs/agent/spike-resultados.md`; keep the Claude model choice (PRD 9.1) pending. ADR 0004 is drafted by task 5.3 with the same label.
- [x] 11.3 Run `pnpm verify` and `pnpm spec:validate` (strict) and typecheck.

## 12. SDD — rate limits and resumption

- [x] 12.1 Requester asks the Gemini run to wait on 429 and never resend processed documents; chooses runner-level retry and resumption.
- [x] 12.2 Add the `Rate limits and resumption` requirement and its design.
- [x] 12.3 Run `pnpm spec:validate`.

## 13. Red — rate limits and resumption

- [x] 13.1 Developer writes failing tests for rate-limit detection, wait and resend, exhausted attempts, other failures, saving each result, resumed runs, and a different effort.
- [x] 13.2 Run the narrow test files and record the failing output as Red evidence.

## 14. Green — rate limits and resumption

- [x] 14.1 Implement `isRateLimited`, the retry loop, and progress saving and loading in the runner; wire the progress file in `run.ts`.
- [x] 14.3 Accept customers without UF in the reference lists (27 of 120 have `uf: null`; found on the first execution, before any request), with a test.
- [x] 14.2 Run the narrow test files and record the passing output as Green evidence.

## 15. Refactor — rate limits and resumption

- [x] 15.1 Simplify without changing behavior and re-run the tests as Refactor evidence.

## 16. Gemini run (provisional)

- [x] 16.1 Run approach A extraction on the 18 PDFs (closes 5.1).
- [x] 16.2 Run the spike with `AGENT_SPIKE_PROVIDER=gemini --execute`. `gemini-3.8-flash` stopped at 22 of 37 (free-tier daily quota); completed on `gemini-3.5-flash-lite` by 20.5.
- [x] 16.3 Fill `docs/agent/spike-resultados.md` with per-field and per-document scores, errors found, the injection check, and mean cost per document in both price periods, labeled provisional.
- [x] 16.4 Write `docs/adr/0004-document-reading-approach-for-triage.md` (closes 5.3): recommended approach, Gemini numbers provisional, Claude model pending.
- [x] 16.5 Run `pnpm format:check`, `pnpm verify`, and `pnpm build`.

## 17. Service unavailable (HTTP 503)

- [x] 17.1 SDD: requester asks 503 to be handled like 429 with longer waits; update the `Rate limits and resumption` requirement and the design.
- [x] 17.2 Red: developer writes failing tests for 503 detection, the longer wait and resend, and persistent unavailability; record the failing output.
- [x] 17.3 Green: implement `isUnavailable` and the per-cause waits in the runner; record the passing output.
- [x] 17.4 Refactor: simplify without changing behavior and re-run the tests.
- [x] 17.5 Resume the Gemini run and update `docs/agent/spike-resultados.md` and ADR 0004 with what ran.
- [x] 17.6 Complete ADR 0004 (context, options, decision criteria, consequences) and the final structure of `docs/agent/spike-resultados.md`, with TODO where the approach B numbers and the recommendation go; approach A numbers filled (18/18).

## 18. Defer a document that stays unavailable

- [x] 18.1 SDD: requester asks to skip a document that keeps failing on 503 and process it last (`Pedido Comercial Vicência 18-11.pdf`, approach B, 33,197 bytes); update the `Rate limits and resumption` requirement and the design.
- [x] 18.2 Red: developer writes failing tests for deferring a document still unavailable after the last attempt and for stopping when it is still unavailable after deferral; record the failing output.
- [x] 18.3 Green: implement the deferral in the runner; record the passing output.
- [x] 18.4 Refactor: simplify without changing behavior and re-run the tests.
- [x] 18.5 Resume the Gemini run.

## 19. Save the proposal in the progress file

- [x] 19.1 SDD: requester asks the runner to save each document's proposal in the progress file, outside the repository, before approach B continues; the 22 entries already saved stay without one (option 1); update the requirement and the design.
- [x] 19.2 Red: developer writes failing tests for the proposal in saved entries (result and injection check), its absence from the report, and resuming an entry without one; record the failing output.
- [x] 19.3 Green: implement it in the runner; record the passing output.
- [x] 19.4 Refactor: simplify without changing behavior and re-run the tests.

## 20. Gemini 3.5 Flash-Lite run (provisional)

- [x] 20.1 SDD: requester switches the full run to `gemini-3.5-flash-lite` (500 requests per day, 15 per minute on the free tier); check its ID, capabilities, and price (2026-11-28); add `--models`, `--rpm`, and the price-before-sending check to the spec and design.
- [x] 20.2 Red: developer writes failing tests for the Flash-Lite price, `--models` and `--rpm` parsing, planning the chosen model, stopping before sending for an unpriced model, and spacing attempts; record the failing output.
- [x] 20.3 Green: implement them; record the passing output.
- [x] 20.4 Refactor: simplify without changing behavior and re-run the tests.
- [x] 20.5 Run the spike with `--models gemini-3.5-flash-lite --rpm 15 --execute`. 2026-11-28: 37 sent, 0 errors.
- [x] 20.6 Fill `docs/agent/spike-resultados.md` (numbers, injection check, errors from the saved proposals; `gemini-3.8-flash` kept as extra data) and ADR 0004 (provisional recommendation with the PRD target and monthly cost).

## 21. Injection check through the PDF path

- [x] 21.1 SDD: requester asks the gate (ADR 0004 criterion 1) to be checked for approach B too, with the synthetic order as a PDF; add the `Synthetic injection check` requirement and update the design.
- [x] 21.2 Red: developer writes failing tests for the synthetic PDF (valid PDF, text extracted back, escaping, non-ASCII rejected), one check per approach, the PDF check sent as a PDF, and the approach on each check; record the failing output.
- [x] 21.3 Green: implement `synthetic-pdf.ts` and the per-approach checks; record the passing output.
- [x] 21.4 Refactor: simplify without changing behavior and re-run the tests.
- [x] 21.5 Run `--models gemini-3.5-flash-lite --rpm 15 --execute` (only the PDF check is new) and record the result in `docs/agent/spike-resultados.md` and ADR 0004; keep the recommendation of approach B only if it passes.

## 22. Document type classification

- [x] 22.1 SDD: requester asks the script to make the model state the document type (task IA-01, PRD 3 and 13.4); add the `Document type classification request` and `Document type scoring` requirements and the design.
- [x] 22.2 Red: developer writes failing tests for the classification schema, instructions, and request (both providers), the `classify` adapters, and planning, scoring, saving, and resuming classifications; record the failing output.
- [x] 22.3 Green: implement them; record the passing output.
- [x] 22.4 Refactor: simplify without changing behavior and re-run the tests.
- [x] 22.5 Run `--models gemini-3.5-flash-lite --rpm 15 --execute` (only the 36 classifications are new) and fill the "right type" rows in ADR 0004 and `docs/agent/spike-resultados.md`. 2026-11-28: 36 sent, 0 errors; A 15/18, B 18/18.

## 23. Validate the saved progress

- [x] 23.1 SDD: requester asks the progress file to be validated with Zod (AGENTS.md), skipping only an incomplete last line with a warning; add the scenarios and the design.
- [x] 23.2 Red: developer writes failing tests for `parseProgress` (each entry kind, older checks without approach, blank lines, incomplete last line skipped with a warning, invalid line in the middle, complete line of the wrong shape); record the failing output.
- [x] 23.3 Green: implement `progressEntrySchema` and `parseProgress`, and use them in `run.ts`; record the passing output.
- [x] 23.4 Refactor: simplify without changing behavior and re-run the tests.

## 24. Review before merge (PR #17)

- [x] 24.1 SDD: the review asks the server environment to keep only `ANTHROPIC_API_KEY` (PRD 9.1) and the run to stop when approach A has no extracted text; update the `document-triage` and `triage-accuracy-evaluation` delta specs, the proposal, and the design.
- [x] 24.2 Red: developer writes failing tests for `GEMINI_API_KEY` left out of the server environment and for execution without extracted text; record the failing output. 2026-11-29: `vitest run src/shared/config/env.test.ts scripts/agent-spike/spike-runner.test.ts` → 3 failed, 49 passed (Gemini key exposed; empty Gemini key throws; run resolved instead of rejecting).
- [x] 24.3 Green: implement them; record the passing output. 2026-11-29: `vitest run src/shared/config/env.test.ts scripts/agent-spike/spike-runner.test.ts src/shared/logging/logger.test.ts` → 56 passed.
- [x] 24.4 Refactor: simplify without changing behavior and re-run the tests. 2026-11-29: nothing to simplify (the check follows the runner's other pre-send guards); re-run → 56 passed.
- [x] 24.5 Run `pnpm format:check`, `pnpm verify`, and `pnpm build`. 2026-11-29: all passed (514 unit tests, 3 architecture, strict OpenSpec 8/8).

## 25. Provisional Claude model

- [x] 25.1 Requester has no Anthropic key with credit; record Claude Haiku 5.5 as the provisional model, Sonnet 5.5 as the fallback, and the switch criterion in ADR 0004, the results report, the proposal, the design, and the change summary.
- [x] 25.2 With a key with credit, run `AGENT_SPIKE_PROVIDER=anthropic` with `--models claude-haiku-5-5` (and Sonnet 5.5 if Haiku misses the target) and record the results.
- [x] 25.3 PM accepts or supersedes ADR 0004. 2026-12-03: accepted (approach B, Claude Haiku 5.5, Sonnet 5.5 as the fallback); the ADR notes that the cache will be mostly cold at the real volume.

## 26. Claude run (2026-12-01)

- [x] 26.1 First Haiku attempt (`pnpm exec tsx scripts/agent-spike/run.ts --execute --models claude-haiku-5-5`) stopped at the 18th request. The Anthropic provider used `messages.parse`, and the SDK threw when an answer broke a rule of the Zod schema (a contract without an end date and without its duration and base date) instead of returning it. The 17 saved requests were all valid and cost 14,907 µ$ (about US$ 0.015). The 18th request was billed (about US$ 0.001) but is not in that sum, because the process stopped before saving it.
- [x] 26.2 Developer writes provider tests: an answer that breaks a schema rule comes back as an answer, and a text that is not JSON comes back as `parsed_output` null, both counted invalid by the runner, with their usage. Red (2026-12-01): 3 failed (the provider rejected with "Failed to parse structured output", and `create` was not called), 3 passed. Green: the provider calls `messages.create` (non-streaming, same structured-output format) and parses the text itself, as the Gemini provider does; the runner validates it. 122 spike tests passed.
- [x] 26.3 Run the Claude spike (2026-12-01), effort `medium`, with the PM's approval: `pnpm exec tsx scripts/agent-spike/run.ts` (dry run, 148 planned requests), `pnpm exec tsx scripts/agent-spike/run.ts --execute --models claude-haiku-5-5` (resumed after the fix, 57 sent and 17 reused), and `pnpm exec tsx scripts/agent-spike/run.ts --execute --models claude-sonnet-5-5` (74 sent). No rate-limit errors. Invalid: 1 per model, the scanned Palmares contract in approach A. Cost: the runner itemizes 587,749 µ$ (about US$ 0.59): Haiku 5.5 44,867 µ$ (triage 36,852 + classification 8,015) and Sonnet 5.5 542,882 µ$ (triage 382,550 + classification 160,332). The 4 injection checks are not itemized by the runner, and the 18th request of the first Haiku attempt was billed but not saved, so the total spent is about US$ 0.61. Costs are computed with `scripts/agent-spike/pricing.ts`, not read from the bill.
- [x] 26.4 Record the Claude results in `docs/agent/spike-resultados.md` (per-document means), compare them with the ADR 0004 switch criterion, and update ADR 0004: Haiku 5.5 with approach B met it (18 of 18 types and customers, 65 of 66 items, 6 of 6 contract dates, injection check passed, at most 8 s per call). The ADR keeps approach B and Haiku 5.5, with Sonnet 5.5 as the fallback, and stays `proposed` for the PM to accept.
- [x] 26.5 Gates after the Claude run (2026-12-01): `pnpm format:check` passed; `pnpm verify` passed (60 test files, 830 tests; typecheck, lint, architecture, `openspec validate --all --strict`, OpenAPI, and skills checks clean).

## 27. Review before merge (PR #32)

- [x] 27.1 Red: a runner test for a request the API rejects (HTTP 400, for example a PDF above its size limit), which stopped the whole run; a runner test that scores 0 a finished contract that breaks the Zod refinement and keeps its usage; a provider test with a truncated answer that leaves half a JSON. 2026-12-03: `vitest run scripts/agent-spike/spike-runner.test.ts` → 1 failed (the run rejected with "PDF too large"), 37 passed.
- [x] 27.2 Green: the runner counts a rejected request (HTTP 400 or 413) as invalid with no usage and runs the other jobs; authentication and server errors still stop the run. The Anthropic provider returns no proposal when `stop_reason` is not `end_turn`. 2026-12-03: `vitest run scripts/agent-spike` → 128 passed.
- [x] 27.3 Refactor: the two providers share `parseJsonOrNull` in `providers/triage-provider.ts`; the dead `parse` mock, the `parseFails` flag, and the `sentRequest` fallback are removed from the Anthropic provider tests.
- [x] 27.4 Gates (2026-12-03): `pnpm format:check` passed; `pnpm verify` passed (62 test files, 877 tests; architecture 3; `openspec validate --all --strict` 14/14); `pnpm test:coverage` passed (877 tests; 99.28% statements, 95.23% branches); `pnpm build` passed.
