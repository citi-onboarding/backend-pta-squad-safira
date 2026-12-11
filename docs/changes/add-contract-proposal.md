---
change_id: add-contract-proposal
date: 2026-12-10
status: in-progress
owners: [Luana Allatta Guerra]
tags: [triage, contracts, ai-agent, ia-04]
related_adrs: [ADR-0004, ADR-0011]
openspec_change: openspec/changes/add-contract-proposal/
---

# Contract proposal from triage (IA-04)

## Objective

The sales manager registered supply contracts by searching the whole PDF for dates, notice period, and conditions (US-020). This change turns the contract the triage reads into a reviewed proposal with dates computed in code. Saving the reviewed contract confirms its document (RN-10, RN-11, RN-19).

## Change made

- `TriageResult.contrato` carries the proposal for a `CONTRATO` triage. It holds the number, client, term, notice period, renewal, payment term (normalized days and the printed text), minimum volume, addendum, source excerpts, `antecedenciaAvisoDias: 30`, `dataLimiteAviso`, and the alerts `CONTRATO_JA_CADASTRADO`, `CONTRATO_LIDO_JA_TERMINOU`, and `PRAZO_DE_PAGAMENTO_A_CONFERIR`.
- The end of a term written as a number of months is computed by `calcularFimDaVigencia`, and the deadline by the shared `calcularDataLimiteAviso` (ADR 0011). The model never computes a date.
- `normalizarPrazoPagamento` turns only "N dias", "N dd", or "N ddl" (with an optional number in words in parentheses) and "à vista" into days. Any other text stays null with an alert.
- The model's answer is validated: `numero` is trimmed, the notice period is limited to 0–3650 days, and the term to 1–120 months. A value outside these limits gets the single new attempt of IA-05, then `ERRO`.
- Contract extraction offers the read-only tool `consultar_contratos(numero)`. It is listed in the IA-05 allowed tools for that request only and is recorded in the IA-05 call shape.
- `POST /contratos` accepts `documentoId`. The contracts repository marks the document `CONFIRMADO` (`confirmadoPorId`, `confirmadoEm` from the service clock) in the same transaction as the contract, with a conditional update. When that update touches no row, the repository rolls back and reads the document again to answer the right problem.
- The `CONTRATO_JA_CADASTRADO` alert leaves out the contract saved from the triage's own document.

## Resulting behavior

- A `CONTRATO` triage returns the proposal with its computed dates, excerpts, and alerts. Other document types keep `contrato: null`.
- A term "12 meses" from 2026-01-01 ends on 2026-12-31. The notice deadline follows `calcularDataLimiteAviso`.
- "30 dias", "45 dd", and "30 (trinta) dias" give 30, 45, and 30 days; "à vista" gives 0. "30/60/90", "3 parcelas mensais", and "dia 10 do mês seguinte" give null with `PRAZO_DE_PAGAMENTO_A_CONFERIR`.
- A number already registered gives `CONTRATO_JA_CADASTRADO`, except for the contract saved from this triage's document. A term that has already ended gives `CONTRATO_LIDO_JA_TERMINOU`.
- `POST /contratos` with a `documentoId` of a `CONTRATO` in `AGUARDANDO_CONFIRMACAO` saves the contract and confirms the document in one transaction.
- A document that is already confirmed returns `409 DOCUMENTO_JA_CONFIRMADO`. Another type or state, including a document discarded during the save, returns `422 DOCUMENTO_INVALIDO`.
- Only a `GERENTE` saves contracts. Nothing is saved without the manager's confirmation.

## Impact

- **API:**
  - `TriageResult.contrato` changes from always null to the proposal for `CONTRATO`.
  - `ContractCreateProblem` gains `DOCUMENTO_JA_CONFIRMADO` (409) and `DOCUMENTO_INVALIDO` (422).
  - `openapi.json` is regenerated.
  - The web review screen (`add-contract-proposal-screen`) consumes this contract.
- **Database:** uses the existing `Documento.confirmadoPorId`, `Documento.confirmadoEm`, and `Contrato.documentoId` columns. No migration.
- **Model provider:** contract extraction sends one more tool definition and may make one more turn for the lookup.
- **Compatibility:** `documentoId` is optional. A contract saved without it behaves as before.
- **Risk:** the end of a term in months uses a provisional rule (base + N months − 1 day), kept in one function.

## Validations executed

Run on Node 22.23.5 in `C:\dev\backend-pta-squad-safira-ia04-impl` at `bea46f3`:

- `pnpm format:check`: all matched files use Prettier code style.
- `pnpm verify`: typecheck and lint pass; Vitest ran 98 files and 1870 tests, all passing; architecture 3 of 3; OpenSpec 32 of 32 valid; `openapi:check` and `skills:check` pass.
- `pnpm test:coverage`: 1870 tests passing. Statements 97.8%, branches 94.69%, functions 96.53%, lines 98.36%.
- `pnpm build`: TypeScript build completed with no errors.
- `pnpm test:integration`: 17 files, 243 of 243 tests passing.
- `pnpm exec openspec validate add-contract-proposal --strict`: "Change 'add-contract-proposal' is valid".
- Spike grading of the real contracts with `gradeContract`: not run. It sends client PDFs to the model provider and spends quota, so it needs the PM's approval first.

## Related artifacts

- Proposal: `openspec/changes/add-contract-proposal/proposal.md`
- Specifications: `openspec/changes/add-contract-proposal/specs/document-triage/spec.md`, `openspec/changes/add-contract-proposal/specs/contract-deadlines/spec.md`
- Design: `openspec/changes/add-contract-proposal/design.md`
- Tasks: `openspec/changes/add-contract-proposal/tasks.md`
- ADRs: ADR-0004 (document reading approach), ADR-0011 (shared contract expiry rule). No new ADR: see Implementation notes.

## Usage

1. Upload a contract PDF to the triage. The result's `contrato` field holds the proposal.
2. The manager reviews and corrects the proposal on the web review screen.
3. The web sends `POST /contratos` with the reviewed fields and the triage's `documentoId`.

## Implementation notes

- **ADR evaluation: not needed.**
  - Reading and updating `Documento` from the contracts repository follows the per-module repository pattern of ADR 0011. It adds no import between modules.
  - The single transaction is local atomicity inside one endpoint, not a cross-cutting decision.
  - `documentoId` is optional and stricter only for callers that send it, and no current client does.
  - The model only reads, as ADR 0004 already decides.
- **Handoff to QA-01:** test US-020 end to end. Upload the spike contracts, check each proposal's dates and alerts against the PDF, save one with its document, and confirm that saving it again returns 409.
- The allowed-tools handoff to S3T14 is no longer needed: IA-05 merged first, and `consultar_contratos` is already in `allowed-tools.ts`.
- E03 (`handle-contract-notices`) is stacked on this branch.
