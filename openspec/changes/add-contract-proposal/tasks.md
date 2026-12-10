## 1. SDD (contract PR)

- [x] 1.1 Read the task, the IA-02, IA-03, and BACK-11 changes, ADR 0004, and the spike results. Write the proposal, the design, and the `document-triage` and `contract-deadlines` deltas.
- [x] 1.2 Run `pnpm spec:validate` and `openspec validate add-contract-proposal --strict`: valid.

## 2. API contract (contract PR)

- [x] 2.1 Red: extend the schema and OpenAPI tests for the nullable payment term and volume, the excerpts, `TriageResult.contrato`, the three contract alerts, the execution record with `contratoProposto`, and the two new contract problem codes. Run them and record the failures. Result, 09/12: 14 of 184 tests fail as expected. The proposal schema does not accept nullable values or excerpts; `TriageResult.contrato` only accepts null; the execution record does not accept `contratoProposto`; `TriageContract` is not published; the two codes do not exist yet.
- [x] 2.2 Green: extend `triage.schemas.ts` (which publishes `TriageContract`), `contracts.schemas.ts`, and `contracts.openapi.ts`. Generate `openapi.json` with `pnpm openapi:generate` and rerun the focused tests. Result: the triage, contracts, and spike tests pass, 503 of 503, and `pnpm openapi:check` passes. The spike grader accepts a null payment term. The service test's model answer gained `trechos`, which the contract now requires.
- [x] 2.3 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`, and record the results. Open the contract PR. Results, 09/12, Node 22.23.5:
  - `format:check`: passed.
  - `verify`: passed, with 92 files and 1739 tests, the architecture test, OpenSpec 31/31, `openapi:check`, and `skills:check`.
  - `test:coverage`: 1739 tests; 97.8% statements, 94.69% branches, 96.53% functions, 98.36% lines.
  - `build`: passed.
  - `test:integration`: 17 files and 232 tests. The first run failed 1: the triage integration test's model answer had no `trechos`. Fixed in this PR, then 232 of 232.
- [x] 2.4 Fix the contract PR review findings with tests: a model excerpt over 300 characters is cut, not rejected; the `POST /contratos` description says the document confirmation arrives with the implementation PR; the spike grader counts a null payment term against a printed one as a miss. Red, 09/12: 3 of 179 tests fail as expected. The proposal schema rejects a 301-character excerpt, so the agent returns `ERRO`; the `POST /contratos` text describes the confirmation as live. The grader test passes, since it covers existing code; with the null branch of `sameText` changed to `return true`, it fails with 1 instead of 5/6. The scenario's `contrato.trechos.renovacao` check belongs to the implementation PR, where `contrato` is computed. Green: the model proposal cuts each excerpt with Zod `overwrite` (a `transform` cannot be sent as JSON Schema), the response keeps `max(300)`, and the three `POST /contratos` texts say the confirmation arrives with the implementation. `openapi.json` regenerated; the 4 files pass, 179 of 179, and `pnpm openapi:check` passes. Refactor: skipped with the requester's approval, since the changes already follow the file's patterns. The second review found the same wording in the `codigo` description of `ContractCreateProblem`: the OpenAPI test now covers it too (Red: 1 failure; Green: 36 of 36 contract tests). Gates after the fixes, 09/12: `format:check`, `verify` (1756 tests, OpenSpec 31/31), `test:coverage` (97.8% statements, 94.69% branches), and `build` passed; `test:integration` passed, 232 of 232.

## 3. Implementation (Red, stacked PR)

- [x] 3.1 Start `feat/contractProposalImpl` on the contract branch. With the fake Anthropic client, add tests for a contract with a printed end, a term in months, dates in words, an addendum, the payment terms "30 dias", "à vista", and "30/60/90", a registered number, a term already over, and `consultar_contratos`. Tests: `payment-term.test.ts`, `contract-proposal.test.ts`, the contract cases in `triage-request.test.ts` (lookup tool, addendum, excerpts, nulls, dates in words), and two route cases in `triage.router.test.ts` (proposal with the lookup, and the registered-number alert recomputed on reopen).
- [x] 3.2 Add contract tests for the document confirmation: 201 with the document confirmed in the same transaction, 409 on the second save, 422 for another type or state, and the document unchanged when the contract fails. Cover the transaction with PostgreSQL integration tests. Also: the router passes the signed-in manager to `create`, the service passes `confirmadoPorId` to the repository, and two concurrent saves of one document give 201 and 409 `DOCUMENTO_JA_CONFIRMADO`.
- [x] 3.3 Run the new tests and record the expected failures. Result, 09/12, Node 22.23.5:
  - Unit, 6 files: 14 of 145 fail. `payment-term.js` and `contract-proposal.js` do not exist; the prompt has no `consultar_contratos`, addendum, excerpt, or dates-in-words instructions; the triage returns `contrato: null`; the router calls `create` without the manager; the service does not pass `confirmadoPorId`. The service mapping of `DOCUMENTO_JA_CONFIRMADO` and `DOCUMENTO_INVALIDO` already passes from the contract PR.
  - Integration, `contracts.integration.test.ts`: 6 of 16 fail. The document stays `AGUARDANDO_CONFIRMACAO`, the second save and the race give 201 instead of 409, and other types or states give 201 instead of 422. The rollback case passes, since the document is not touched today.
  - Typecheck fails only on the missing modules, `contractNumberExists`, and the second `create` argument.

## 4. Implementation (Green)

- [x] 4.1 Add `payment-term.ts`, the `consultar_contratos` tool and the addendum instruction in `triage-request.ts`, the stored proposal, and the computed `contrato` in `triage.service.ts`. Reuse `calcularFimDaVigencia` and `calcularDataLimiteAviso`. Done, plus `contract-proposal.ts` (`buildContractProposal`). The agent rule 1 names the contract lookup only for contracts. The alert date reuses `brazilianDate`. Payment terms with cash and a number, or over the PostgreSQL integer, are left to check (tests added).
- [x] 4.2 Extend contract creation with the ordered document checks and the transaction with the conditional document update. Done: the router passes the signed-in manager, the service passes `confirmadoPorId`, and the repository checks missing, confirmed, then type or state before one transaction with a conditional `updateMany`.
- [x] 4.3 Run the focused tests from Red and record the results. Result, 10/12, Node 22.23.5, after merging the reviewed contract branch:
  - Unit, triage and contracts: 15 files, 418 of 418. Typecheck and lint pass.
  - `contracts.integration.test.ts`: 16 of 16, including two concurrent saves of one document.
  - `triage.integration.test.ts`: 17 of 17. The contract case no longer expects `contrato: null`; it now checks the computed proposal and covers `contractNumberExists` with a new and a seeded number.
  - A Red fixture lacked `antecedenciaAvisoDias`, which the body requires; fixed in the test.

## 5. Implementation (Refactor)

- [x] 5.1 Improve the changed code without changing behavior, keeping module isolation and the transaction boundary. Rerun the affected suites. Done, 10/12: the agent runs one typed turn per document type, so the contract proposal needs no cast; `contractForReview` takes only the proposal and the customer, and the caller decides when a contract applies. Unit (triage, contracts, spike): 25 files, 547 of 547; typecheck and lint pass. Integration (triage and contracts): 33 of 33.

## 6. Implementation (Consolidation)

- [ ] 6.1 Review with `/code-review` and `/citi-code-review` and fix the findings with tests. `/citi-code-review`, 10/12: request changes, with 1 critical and 3 improvements.
  - Critical 1, fixed: the OpenAPI kept the contract PR's "until the IA-04 implementation" wording. Red: `describes the document confirmation as live` failed on the 409 text. Green: the four texts describe the confirmation as live; `openapi.json` regenerated; 36 of 36 contract OpenAPI and schema tests; `openapi:check` passes. Refactor: skipped, text only.
  - Improvement 2, fixed: a confirmed triage showed `CONTRATO_JA_CADASTRADO` about its own contract. Spec first: the alert leaves out the contract saved from this triage's document, with the scenario "Triage reopened after its contract was saved", and the design explains it. Red: the router read passed only the number, and the integration case "drops the registered-number alert once the triage's own contract is saved" still showed the alert. Green: `contractNumberExists(numero, ignorarDocumentoId?)`, with the read passing its document; triage unit 294 of 294; triage and contracts integration 34 of 34. Refactor: the router test is renamed to what it checks; 36 of 36.
  - Improvements 3 and 4, fixed. A document discarded during the save answered `DOCUMENTO_JA_CONFIRMADO`, and `confirmadoEm` used `new Date()` in the repository instead of the service clock.
    - Red: the new `contracts.repository.test.ts` answered `DOCUMENTO_JA_CONFIRMADO` for a discarded document, and the service passed no `confirmadoEm`.
    - Green: when the conditional update touches no row, the repository rolls back and reads the document again with the ordered checks, so a discarded document gives `DOCUMENTO_INVALIDO`. The service passes `confirmadoEm` from its clock. Contracts unit 127 of 127; contracts and triage integration 34 of 34.
    - Refactor: none needed.
  - Merge of IA-05 (`develop` at 050c764), 10/12. IA-05 moved the agent loop to `triage-agent.ts` and added the allowed tool list. Spec first: `consultar_contratos` is allowed only in the contract extraction request, a call elsewhere is refused, invalid arguments count as the single new attempt, and the call is recorded in the IA-05 shape (`entrada`, `codigos: []`).
- [ ] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`, and record the results in the implementation PR.
- [ ] 6.3 Run the spike contracts through the real triage and grade them with `gradeContract`, only with the PM's approval, since this sends client PDFs to the model provider and spends quota. Record the table in the PR, or record that it was not run.
- [ ] 6.4 Write `docs/changes/add-contract-proposal.md`, and the handoff to QA-01 and to whoever is on S3T14 (`consultar_contratos` in the allowed tools).
