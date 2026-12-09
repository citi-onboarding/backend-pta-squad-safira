---
change_id: evaluate-document-reading-for-triage
date: 2026-11-28
status: in-progress
owners: [Gabriel Freitas de Albuquerque]
tags: [triage, ai-agent, documents, spike]
related_adrs: [ADR-0004]
openspec_change: openspec/changes/evaluate-document-reading-for-triage/
---

# Evaluate document reading for triage

## Objective

Decide, with measurements against a reviewed answer key, how the triage agent
(PRD 9.1) should read customer orders and supply contracts: extracted text
(approach A) or the PDF itself (approach B). Later, with the same tooling,
choose the Claude model. Task: IA-01 (spike), feeding IA-02.

## Change made

- **Triage contract** in `src/modules/triage/`:
  - `triage.schemas.ts`: Zod proposal schemas for orders and contracts, with
    customer and product codes from reference lists, terms in integer cents
    (RN-13), and a fixed set of alert categories.
  - `notice-deadline.ts`: computes the notice deadline from the end of term
    (RN-11).
  - `term-end.ts`: computes the end of a term stated as a duration, as base
    date + N months − 1 day (RN-19).
  - `triage-request.ts`: the shared prompt pieces. The agent gets role
    instructions with no tools in the spike (IA-02 defines the tools RN-19
    allows), the reference lists, and the document as a
    delimited data block whose closing delimiter is neutralized, or as a PDF.
    Document instructions are reported as `INSTRUCAO_NO_DOCUMENTO`, never
    followed (RN-10). `classificationInstructions`, `classificationPrompt`,
    and `buildClassificationRequest` ask only for the document type, with
    the same document content and no reference lists.
  - `triage.schemas.ts` also has `classificacaoSchema`
    (`pedido` | `contrato` | `outro`).
- **Configuration:** optional server-only `ANTHROPIC_API_KEY` in
  `src/shared/config/env.ts`, the only model provider of the product (PRD 9.1).
  `GEMINI_API_KEY` is read only by the spike. Both keys are redacted by the
  logger and commented in `.env.example` with `AGENT_SPIKE_PROVIDER`.
- **Spike tooling** in `scripts/agent-spike/`:
  - `extraction-quality.ts`, `extract-text.ts`: text extraction with `unpdf`,
    classified `good`, `scrambled`, or `empty`.
  - `answer-key.ts`, `grader.ts`: answer-key loading and per-field scoring.
  - `pricing.ts`: checked prices with validity periods; cost in integer
    microdollars, rounded per request.
  - `providers/`: one `TriageProvider` interface (`triage` and
    `classify`) with Anthropic and Gemini adapters, selected by
    `AGENT_SPIKE_PROVIDER`.
  - `synthetic-pdf.ts`: a minimal one-page PDF for the injection check on
    the PDF path.
  - `spike-runner.ts`, `run.ts`: dry run by default.
    - On 429 and 503 it waits and resends the same request, with longer waits
      on 503.
    - A document still unavailable after 8 attempts is deferred once to the
      end of the run.
    - Each result is saved as soon as it arrives, with the model's proposal,
      and a resumed run skips saved documents.
    - `progress.ts` validates each saved line with Zod before resuming. Only
      an incomplete last line (an interrupted write) is skipped, with a
      warning; any other invalid line stops the run naming it.
    - `--models` replaces the provider's default models, and an unpriced
      model stops the run before sending.
    - `--rpm` spaces attempts to stay within a per-minute limit.
    - One injection check per approach, and one classification per document
      and approach, scored against the answer key's lists.
- **Dependencies at the start of IA-02:** `@anthropic-ai/sdk@1.12.0` was a
  runtime dependency. `@google/genai@3.6.1` and `unpdf@1.9.1` were development
  dependencies (exact versions).
- **Documentation:** `docs/agent/spike-resultados.md` (results, provisional)
  and ADR 0004 (proposed).

## Resulting behavior

- The server behaves as before. `ANTHROPIC_API_KEY` is optional, never
  logged, and an empty value fails startup. The server ignores `GEMINI_API_KEY`.
- `run.ts` without `--execute` builds every request and reports the planned
  count per provider, approach, and model. It sends nothing: 74 for Gemini, 148
  for Anthropic (triage and classification per document and approach, plus
  one injection check per approach and model).
- `run.ts --execute` stops before sending if `AGENT_SPIKE_PROVIDER` or that
  provider's key is missing, and names the missing variable. With approach A,
  it also stops if a document has no extracted text file, and names the files.
- During execution:
  - each result is appended to
    `materiais-distrilux/spike/progresso-<provider>-<effort>.jsonl`, outside
    the repository;
  - a 429 waits 5 s, doubling up to 60 s; a 503 waits 60 s, doubling up to
    300 s;
  - after 8 attempts a 429 stops the run and keeps what it saved, while a
    document still answered 503 is deferred once to the end of the run;
  - any other error stops the run at once.
- A resumed run sends only the documents without a saved result for the same
  provider, model, approach, and effort.
- Spike results on 2026-11-28 (provisional, Gemini 3.5 Flash-Lite, all 74
  requests):
  - approach A: 15 of 18 valid and 15 of 18 types right; the 3 documents
    without a text layer failed;
  - approach B: 18 of 18 valid and 18 of 18 types right, with every customer,
    item, quantity, and date right;
  - injection check passed in both approaches (text and PDF);
  - ADR 0004 recommends approach B, provisionally;
  - the partial Gemini 3.8 Flash run (22 of 37) is kept as extra data;
  - Claude Haiku 5.5 is the provisional model (Sonnet 5.5 as the fallback),
    not measured, because there is no Anthropic key with credit yet.

## Impact

- No API, database, or runtime change for the portal. The proposal contract,
  notice deadline, and request builder in `src/modules/triage/` are the base
  IA-02 builds on.
- The run sends fictitious sample documents to the selected provider. The
  repository holds only aggregated scores, per-document scores, and
  extraction classes, never document content.
- Risk: the Gemini numbers do not choose the Claude model and may not carry
  over to Claude. The Anthropic run is required before IA-02 fixes its
  pipeline.

## Validations executed

- `pnpm verify` (2026-11-28): 31 test files and 355 tests passed, typecheck
  and lint clean, `openspec validate --all --strict` 5/5 passed, OpenAPI and
  skills checks passed.
- `pnpm test:coverage` (2026-11-28): 355 tests passed. `vitest.config.ts`
  measures coverage for `src/shared` only, which is at 99.45% statements,
  93.81% branches, 100% functions, and 100% lines. The code in
  `src/modules/triage` and `scripts/agent-spike` has tests, but it is outside
  the project's coverage scope.
- `pnpm build` (2026-11-28): passed.
- `pnpm format:check` (2026-11-28): passed.
- Red, Green, and Refactor evidence per cycle is recorded in
  `openspec/changes/evaluate-document-reading-for-triage/tasks.md`.
- `pnpm test:container` (2026-11-28): passed. The production image and the
  migration image built, the 1 migration was applied, and the output was
  "Production container smoke test passed." The image includes
  `src/modules/triage`, which is not wired to any route.
- `pnpm test:integration`: not applicable. No database or migration change.
- Claude run (2026-12-01), effort `medium`, approved by the PM:
  - `pnpm exec tsx scripts/agent-spike/run.ts`: dry run, 148 planned requests
    (74 per model);
  - `pnpm exec tsx scripts/agent-spike/run.ts --execute --models claude-haiku-5-5`:
    74 requests (17 in the first attempt, which stopped on the provider bug,
    and 57 after the fix);
  - `pnpm exec tsx scripts/agent-spike/run.ts --execute --models claude-sonnet-5-5`:
    74 requests;
  - result: Haiku 5.5 with approach B met the ADR 0004 switch criterion, so
    the ADR keeps approach B and Haiku 5.5 (see `docs/agent/spike-resultados.md`);
  - invalid answers: 1 per model, the scanned Palmares contract in approach A;
  - cost: the runner itemizes 587,749 µ$ (about US$ 0.59): Haiku 5.5 44,867 µ$ (triage 36,852 + classification 8,015) and Sonnet 5.5 542,882 µ$ (triage 382,550 + classification 160,332). The 4 injection checks are not itemized by the runner, and the 18th request of the first Haiku attempt was billed but not saved, so the total spent is about US$ 0.61. Costs are computed with `scripts/agent-spike/pricing.ts`, not read from the bill.
- Gates after the Claude run (2026-12-01): `pnpm format:check` passed; `pnpm verify` passed (60 test files, 830 tests; typecheck, lint, architecture, `openspec validate --all --strict`, OpenAPI, and skills checks clean).

## Related artifacts

- Proposal: `openspec/changes/evaluate-document-reading-for-triage/proposal.md`
- Design: `openspec/changes/evaluate-document-reading-for-triage/design.md`
- Specs: `openspec/changes/evaluate-document-reading-for-triage/specs/document-triage/spec.md`,
  `openspec/changes/evaluate-document-reading-for-triage/specs/triage-accuracy-evaluation/spec.md`
- Tasks: `openspec/changes/evaluate-document-reading-for-triage/tasks.md`
- ADR: `docs/adr/0004-document-reading-approach-for-triage.md`
- Results: `docs/agent/spike-resultados.md`

## Usage

Run from the backend, with `materiais-distrilux/` next to it:

```sh
# Dry run: plans every provider, sends nothing.
pnpm exec tsx scripts/agent-spike/run.ts

# Extract the text for approach A first; the real run stops without it.
pnpm exec tsx scripts/agent-spike/extract-text.ts

# Real run: needs AGENT_SPIKE_PROVIDER (gemini | anthropic) and that
# provider's key in .env. Run it again to resume after a stop.
pnpm exec tsx scripts/agent-spike/run.ts --execute

# The A × B run of 2026-11-28 (Gemini free tier, 15 requests per minute):
pnpm exec tsx scripts/agent-spike/run.ts --models gemini-3.5-flash-lite --rpm 15 --execute
```

`--effort` selects the effort (default `medium`). Each effort has its own
progress file.

## Implementation notes

- **Claude run bug (2026-12-01):** the Anthropic provider called `messages.parse`, and the SDK throws when an answer is not JSON or breaks a rule of the Zod schema, such as a contract without an end date and without its duration and base date. The first Haiku attempt stopped at its 18th request. The provider now calls `messages.create` and parses the text itself, as the Gemini provider does, so such an answer counts as invalid with its usage kept (`scripts/agent-spike/providers/anthropic-provider.ts`, tested in `anthropic-provider.test.ts`). The 18th request of that attempt was billed (about US$ 0.001) but is not in the summed cost, because the process stopped before saving it.

- Gemini free tier: 20 requests per day for `gemini-3.8-flash`, with frequent
  503 bursts, so its run stopped at 22 of 37. The requester moved the full run
  to `gemini-3.5-flash-lite` (500 requests per day, 15 per minute), which ran
  all 74 (the 37 planned, then the PDF injection check, then 36
  classifications) in a few minutes.
  Costs are computed at the paid-tier price, so
  nothing was billed.
- Gemini 3.8 Flash prices double on 2027-01-01; Gemini 3.5 Flash-Lite has a
  single price. The cost depends on the run date, and
  `pricing.ts` rejects a date with no checked price.
- The `scrambled` class for contracts likely reflects the term matcher, not
  unusable text. See the caveat in `spike-resultados.md`.
- Progress entries carry the model's proposal (`proposta`) from 2026-11-28
  on, only in the progress file outside the repository. The 22 entries saved
  earlier have none and were not re-sent, so their lost points can be traced
  to a field group but not to the exact term.
- The term-end rule (− 1 day, CF-2025-019) is an assumption to confirm with the
  client. At month end it gives 2026-01-31 + 1 month = 2026-02-27.
- Prices are not measured, because the answer key has none. Reading the price
  printed in the PDF is US-025 (Could).
- Items outside the catalog (`produto` null) are paired by line count, not by
  description (see `spike-resultados.md`).
- The Claude run confirmed ADR 0004 and the Haiku choice against the switch
  criterion (PRD 9.1), and the PM accepted the ADR on 2026-12-03.
- Findings for IA-02:
  - normalize the payment term in code;
  - tune the alerts;
  - extend the injection check to scans and images;
  - implement the read-only tools listed in ADR 0004;
  - reuse `@anthropic-ai/sdk` from `dependencies` when triage is wired to a
    route;
  - call `messages.create` and validate the answer with the Zod schema, as
    the spike provider does: `messages.parse` (through `zodOutputFormat` in
    `triage-request.ts`) throws on an answer that breaks a refinement, which
    would become a 500 instead of an invalid answer and a retry (US-023);
  - change rule 1 of the instructions ("you have no tools") when the agent
    gets tools;
  - show the reason for the classification (US-018);
  - measure recognizing `outro` (US-024), which the sample cannot test
    because it has no document of another kind;
  - add examples to the prompt (few-shot), which may improve the alerts;
  - apply the provisional limits in ADR 0004 (3 pages, 5 MB, 20 s per call,
    16,000 output tokens), with "Não foi possível ler este arquivo" (US-018)
    over them;
  - measure latency and cost on the full flow.
