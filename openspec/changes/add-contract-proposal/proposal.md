## Why

The sales manager registers supply contracts by searching the whole PDF for the dates, the notice period, and the conditions (US-020). IA-02 already classifies a contract and extracts a proposal, but the triage result returns `contrato: null` and the proposal is discarded. IA-04 (S3T16) exposes the reviewed proposal, computes every date in code (RN-11, RN-19), and confirms the document when the reviewed contract is saved. Nothing is saved without the manager's confirmation (RN-10).

## What Changes

- **The contract proposal schema the model answers.**
  - `prazo_pagamento` and `volume_minimo_mensal_centavos` become nullable, so a contract without them does not force the model to invent a value.
  - New `trechos`: the short source excerpts of the end of term, notice period, renewal, payment term, and minimum volume, each one nullable.
  - Extraction of a contract gets the read-only tool `consultar_contratos(numero)`, which says whether the number is already registered.
- **`TriageResult.contrato` for a `CONTRATO` triage.** It carries:
  - the number, client, term, and notice period;
  - `fimCalculadoPelaVigencia`;
  - renewal, payment term (normalized days and the printed text), minimum volume, and addendum;
  - `antecedenciaAvisoDias: 30`, which the model never reads (question 19);
  - `dataLimiteAviso`, computed by `calcularDataLimiteAviso`;
  - the excerpts, and the registry alerts `CONTRATO_JA_CADASTRADO`, `CONTRATO_LIDO_JA_TERMINOU`, and `PRAZO_DE_PAGAMENTO_A_CONFERIR`.
- **Dates computed in code.** An end stated as a duration in months is computed with `calcularFimDaVigencia` (base + N months − 1 day, a provisional rule kept in one function). The deadline uses the shared `calcularDataLimiteAviso`. A payment term such as "30 dias" becomes 30 and "à vista" becomes 0. A schedule such as "30/60/90" stays null with an alert.
- **`POST /contratos` with `documentoId`.** The document must be a `CONTRATO` in `AGUARDANDO_CONFIRMACAO`. It is marked `CONFIRMADO`, with `confirmadoPorId` and `confirmadoEm`, in the same transaction as the contract. A confirmed document gives `409 DOCUMENTO_JA_CONFIRMADO`. Another type or state gives `422 DOCUMENTO_INVALIDO`.
- **Two PRs.** The OpenAPI contract is published in the first PR, for the web to start with a mock. The behavior follows in a second PR stacked on it.

### Scope

- **Included:**
  - the contract proposal, its dates, the payment term normalization, and the registry alerts;
  - the `consultar_contratos` tool;
  - the document confirmation on save.
- **Deferred:**
  - the review screen (web, same task, its own change `add-contract-proposal-screen`);
  - notices and "Marcar como tratado" (E03);
  - editing a saved contract and forwarding the document (E06).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `document-triage`: extends the active IA-02 and IA-03 deltas with the contract proposal, its computed dates, its alerts, and the `consultar_contratos` tool.
- `contract-deadlines`: extends the active BACK-11 delta. Saving a contract with `documentoId` confirms the document in the same transaction.

## Impact

- **Business:** delivers US-020 and unblocks the acceptance test (QA-01).
- **API:**
  - `TriageResult.contrato` changes from always null to the proposal for `CONTRATO`.
  - `ContractCreateProblem` gains `DOCUMENTO_JA_CONFIRMADO` (409) and `DOCUMENTO_INVALIDO` (422).
  - The generated `openapi.json` changes in the first PR.
- **Database:** uses the existing `Documento.confirmadoPorId`, `Documento.confirmadoEm`, `Contrato.documentoId`, and the execution JSON. No migration.
- **Security:**
  - Only a `GERENTE` saves contracts.
  - The model only reads (ADR 0004, RN-19).
  - The document instructions stay observations (RN-10).
  - `consultar_contratos` returns only whether the number exists.
- **Observability:** the execution record keeps the proposed contract and the tool calls. Logs exclude document content and customer data.
- **Documentation:** OpenAPI, this change, and `docs/changes/add-contract-proposal.md`.
