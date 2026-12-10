---
change_id: harden-triage-agent
date: 2026-12-09
status: in-progress
owners: [Gabriel Freitas de Albuquerque]
tags: [triage, ai-agent, limits, cost, ia-05]
related_adrs: [ADR-0004]
openspec_change: openspec/changes/harden-triage-agent/
---

# Triage agent limits, retry, record, and cost (IA-05)

## Objective

Close US-023: a malicious document or a model fault cannot cause harm, every
model call is bounded in time and tokens, and every run records its model,
calls, tokens, and estimated cost.

## Change made

- `allowed-tools.ts` is the single list of tools, used to offer them to the
  model and to refuse any other.
- `agent-policy.ts` holds the limits and the provisional retry, fallback, cost,
  and record rules.
- `triage-agent.ts` holds the agent loop, split from `triage.service.ts`, which
  keeps upload, review, and recording.
- `pricing.ts` moved from `scripts/agent-spike/` to the triage module; the spike
  imports it from there.
- Migration `20261209120000_add_agent_run_details` adds `modelo`, `tentativas`,
  `tokensEntrada`, and `tokensSaida` to `ExecucaoAgente`.
- Migration `20261209130000_allow_unknown_agent_run_attempts` makes `tentativas`
  nullable without a default and clears the 1 written on older rows, so a record
  from before IA-05 has no call count. A refused tool name is stored with at most
  100 characters.
- `scripts/agent-spike/measure-triage.ts` measures the production flow with the
  real model.

## Resulting behavior

- A tool outside the list runs nothing, is recorded as refused, and the turn
  continues.
- An answer outside its schema gets one new attempt; a second failure records
  `ERRO` with nothing else written.
- HTTP 429 and 5xx get one new attempt; 5xx or overload then gets one call to
  the fallback model.
- A call is limited to 20 s and 16,000 output tokens, and a document to 60 s.
- Each run records duration, model, calls, tokens, and cost in microdollars.
- The `detalhe` of every step, including the new ones, is in Portuguese.

## Impact

- No new HTTP field or status code; the `passos.acao` description lists the new
  steps.
- The migration is additive. Records written before it remain readable.
- Logs keep only the document id and the failure code.

## Validations executed

Run on Node 22.23.2 on 2026-12-09, Windows 10, with `develop` up to #68 merged.

- `pnpm format:check`: passed.
- `pnpm verify` (typecheck, lint, 1,768 unit tests, 3 architecture tests, 31
  strict OpenSpec validations, OpenAPI, skills): passed.
- `pnpm test:integration`: passed, 235 tests in 17 files.
- `pnpm build`: passed.
- `pnpm test:container`: the script failed because a local API container held
  port 3001. A copy outside the repository that publishes host port 3011 passed,
  with both migrations applied.
- `pnpm test:coverage`: last run before #67 and #68 and before the second
  migration, 98.36% lines.
- `openspec validate harden-triage-agent --strict`: passed (part of `verify`).

## Related artifacts

- [Proposal](../../openspec/changes/harden-triage-agent/proposal.md)
- [Specification](../../openspec/changes/harden-triage-agent/specs/document-triage/spec.md)
- [Design](../../openspec/changes/harden-triage-agent/design.md)
- [Tasks](../../openspec/changes/harden-triage-agent/tasks.md)
- [ADR-0004](../adr/0004-document-reading-approach-for-triage.md)

## Usage

`TRIAGE_MODEL` and `TRIAGE_FALLBACK_MODEL` select the models. The measurement
command is in ADR-0004, section "Measurement of the full flow (IA-05)".

## Implementation notes

- Provisional choices: a lookup records the CNPJ or name the model sent; a rate
  limit (429) never reaches the fallback model; `Retry-After` is read only in
  seconds; one completed call without a checked price makes the whole cost null.
- A timed-out call counts as a call but has no tokens or cost, although the
  provider may bill it.
- An allowed tool with invalid arguments records `ERRO` without a new attempt.
- The real-model measurement has not been run.
- The `document-triage` delta must be archived after `add-document-triage`.
