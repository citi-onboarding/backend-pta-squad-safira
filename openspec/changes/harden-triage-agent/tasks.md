## 1. SDD

- [x] 1.1 Write the proposal, the `document-triage` delta spec, and the design; run `openspec validate harden-triage-agent --strict`.
- [x] 1.2 Check whether `scripts/agent-spike/run.ts` measures the full triage flow with a cold cache, and agree the smallest adjustment with the requester before changing it.

## 2. Red

- [x] 2.1 The developer writes the failing tests from the scenarios, with a fake Anthropic client, clock, wait, and deadline: refused tool, invalid then valid, invalid twice, truncated answer, 429 and 5xx with and without `Retry-After`, call above 20 s, 60 s budget, fallback model, fallback also failing, usage and cost with cache tokens over several calls, model without a price, image injection, IA-02 execution records, repository persistence, and the PostgreSQL integration record.
- [x] 2.2 Create the minimal skeletons (allowed-tool list, policy constants, moved price table) so assertions, not imports, fail.
- [x] 2.3 Run the narrowest test files and record the Red output.

## 3. Green

- [x] 3.1 Allowed-tool list, refusal, and lookup records.
- [x] 3.2 Schema retry, provider retry with wait and `Retry-After`, timeout, budget, and fallback.
- [x] 3.3 Usage, cost, migration, repository, execution schema, and fallback wiring in `create-app.ts`.
- [x] 3.4 Move `pricing.ts` and its test with `git mv`; the spike imports `TokenUsage` and `costOf` from `src`.
- [x] 3.5 Update the `passos.acao` description and regenerate `openapi.json`.
- [x] 3.6 Run the narrowest tests and record the Green output.

## 4. Refactor

- [x] 4.1 Simplify the loop without changing behavior; keep the tests green and record the output.

## 5. Consolidation

- [x] 5.1 Run `pnpm format:check`, `pnpm verify` (typecheck, lint, tests, strict OpenSpec validation, OpenAPI check), `pnpm test:coverage`, `pnpm test:integration`, `pnpm build`, and `pnpm test:container`.
- [x] 5.2 Add the measurement section to ADR-0004 with the empty table and the PowerShell command.
- [x] 5.3 Write `docs/changes/harden-triage-agent.md` from `docs/templates/change.md`.
- [ ] 5.4 Archive only after explicit confirmation from the requester.
