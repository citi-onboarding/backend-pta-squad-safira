---
change_id: evaluate-document-reading-for-triage
date: 2026-11-28
status: in-progress
owners: []
tags: [triage, ai-agent, documents, spike]
related_adrs: [ADR-0003]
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
    instructions with no tools, the reference lists, and the document as a
    delimited data block whose closing delimiter is neutralized, or as a PDF.
    Document instructions are reported as `INSTRUCAO_NO_DOCUMENTO`, never
    followed (RN-10).
- **Configuration:** optional server-only `ANTHROPIC_API_KEY` and
  `GEMINI_API_KEY` in `src/shared/config/env.ts`, both redacted by the logger,
  and commented in `.env.example` with `AGENT_SPIKE_PROVIDER`.
- **Spike tooling** in `scripts/agent-spike/`:
  - `extraction-quality.ts`, `extract-text.ts`: text extraction with `unpdf`,
    classified `good`, `scrambled`, or `empty`.
  - `answer-key.ts`, `grader.ts`: answer-key loading and per-field scoring.
  - `pricing.ts`: checked prices with validity periods; cost in integer
    microdollars, rounded per request.
  - `providers/`: one `TriageProvider` interface with Anthropic and Gemini
    adapters, selected by `AGENT_SPIKE_PROVIDER`.
  - `spike-runner.ts`, `run.ts`: dry run by default. On 429 and 503 it waits
    and resends the same request, with longer waits on 503. Each result is
    saved as soon as it arrives, and a resumed run skips saved documents.
- **Dev dependencies:** `@anthropic-ai/sdk@1.12.0`, `@google/genai@3.6.1`,
  `unpdf@1.9.1` (exact versions).
- **Documentation:** `docs/agent/spike-resultados.md` (results, provisional)
  and ADR 0003 (proposed).

## Resulting behavior

- The server behaves as before. The model keys are optional, never logged,
  and an empty value fails startup.
- `run.ts` without `--execute` builds every request and reports the planned
  count per provider, approach, and model. It sends nothing: 37 for Gemini, 74
  for Anthropic.
- `run.ts --execute` stops before sending if `AGENT_SPIKE_PROVIDER` or that
  provider's key is missing, and names the missing variable.
- During execution:
  - each result is appended to
    `materiais-distrilux/spike/progresso-<provider>-<effort>.jsonl`, outside
    the repository;
  - a 429 waits 5 s, doubling up to 60 s; a 503 waits 60 s, doubling up to
    300 s;
  - after 8 attempts the run stops and keeps what it saved;
  - any other error stops the run at once.
- A resumed run sends only the documents without a saved result for the same
  provider, model, approach, and effort.
- The spike's state on 2026-11-28 (provisional, Gemini):
  - approach A has run on 18/18 documents; on the 15 with a text layer,
    customer, items, quantities, and dates were all correct;
  - approach B and the injection check are still running on the free tier
    (TODO);
  - the reading approach is not decided yet (TODO in ADR 0003), and the Claude
    model choice is pending.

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

- `pnpm verify` (2026-11-28): 321 unit tests passed, typecheck and lint clean,
  `openspec validate --all --strict` 5/5 passed, OpenAPI and skills checks
  passed.
- `pnpm format:check` (2026-11-28): passed.
- Red, Green, and Refactor evidence per cycle is recorded in
  `openspec/changes/evaluate-document-reading-for-triage/tasks.md`.
- TODO before archiving: `pnpm test:coverage` and `pnpm build` (tasks 6.1,
  16.5).
- `pnpm test:integration` and `pnpm test:container`: not applicable. No
  database, migration, or runtime delivery change.

## Related artifacts

- Proposal: `openspec/changes/evaluate-document-reading-for-triage/proposal.md`
- Design: `openspec/changes/evaluate-document-reading-for-triage/design.md`
- Specs: `openspec/changes/evaluate-document-reading-for-triage/specs/document-triage/spec.md`,
  `openspec/changes/evaluate-document-reading-for-triage/specs/triage-accuracy-evaluation/spec.md`
- Tasks: `openspec/changes/evaluate-document-reading-for-triage/tasks.md`
- ADR: `docs/adr/0003-document-reading-approach-for-triage.md`
- Results: `docs/agent/spike-resultados.md`

## Usage

Run from the backend, with `materiais-distrilux/` next to it:

```sh
# Dry run: plans every provider, sends nothing.
pnpm exec tsx scripts/agent-spike/run.ts

# Real run: needs AGENT_SPIKE_PROVIDER (gemini | anthropic) and that
# provider's key in .env. Run it again to resume after a stop.
pnpm exec tsx scripts/agent-spike/run.ts --execute
```

`--effort` selects the effort (default `medium`). Each effort has its own
progress file.

## Implementation notes

- Gemini free tier: 20 requests per day for `gemini-3.8-flash`, with frequent
  503 bursts, so 37 requests take more than one day. Costs are computed at the
  paid-tier price; nothing was billed.
- Gemini prices double on 2027-01-01. The cost depends on the run date, and
  `pricing.ts` rejects a date with no checked price.
- The `scrambled` class for contracts likely reflects the term matcher, not
  unusable text. See the caveat in `spike-resultados.md`.
- Progress entries carry the model's proposal (`proposta`) from 2026-11-28
  on, only in the progress file outside the repository. The 22 entries saved
  earlier have none and were not re-sent, so their lost points can be traced
  to a field group but not to the exact term.
- The term-end rule (− 1 day, CF-2025-019) is an assumption to confirm with the
  client.
- Keep this change active until approach B, the injection check, and the
  Claude run complete ADR 0003.
