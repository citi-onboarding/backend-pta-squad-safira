## 1. SDD (contract PR)

- [x] 1.1 Write the proposal, design decisions, and deltas for `document-triage` and `order-assembly` using the OpenSpec instructions.
- [x] 1.2 Run `pnpm spec:validate`. Strict validation passed for all 28 items.
- [x] 1.3 Review the SDD before editing the contract.

## 2. API contract (contract PR)

- [x] 2.1 After SDD approval, extend the existing schema and OpenAPI tests for the purchase order proposal, tool arguments, review result, legacy execution records, `documentoId`, and the coded document errors. Run the focused tests.
- [x] 2.2 Extend `triage.schemas.ts` and `orders.schemas.ts`. Update `triage.openapi.ts` and `orders.openapi.ts` with the roll message template, all four item states, alert examples, and `POST /pedidos` examples for document confirmation. Generate `openapi.json` with `pnpm openapi:generate` and rerun the focused tests.
- [x] 2.3 Run `pnpm format` followed by `pnpm format:check && pnpm verify`. Present the contract PR for review before starting runtime work. After merging `develop` (#62), all gates passed: `verify` with 87 files and 1,580 tests, coverage 99.12% statements and 95.69% branches, build, 16 integration files with 226 tests, and the container smoke test.

## 3. Implementation (Red)

- [x] 3.1 Start `feat/orderDraftFromDocumentImpl` on the contract branch after approval. Add tests with a fake Anthropic client for the tools, extracted source lines and prices, item statuses, roll conversion, registry alerts including expired contracts, customer changes, and missing catalog matches. Added 38 triage cases across three files, with 33 assertion or response-validation failures, 4 compatibility passes, and 1 roll-table case blocked by the missing module.
- [x] 3.2 Write order tests for manual empty drafts, the document validation order and errors, confirmation with an expired contract, and item setting after confirmation. Cover new draft creation alongside an open draft, atomic confirmation, duplicate confirmation, and the portfolio guard with PostgreSQL integration tests. Added 5 passing HTTP compatibility cases and 16 PostgreSQL cases, with 13 expected failures for the missing document path and 3 existing guard passes.
- [x] 3.3 Run the narrowest new tests first, then the related suites. Record the expected failures and pause for Green approval. Ran focused tests before the full suite and recorded 33 failed and 1,702 passed unit cases plus the missing roll-table suite, 13 failed and 3 passed PostgreSQL cases, and the roll-table TS2307.

## 4. Implementation (Green)

- [x] 4.1 Add the read-only tools and prompt examples from the synthetic spike cases. Persist proposed items in the execution result and calculate the current review result and alerts. Add the provisional roll-length table. Reuse the S3T15 contract expiry rule already in `develop`. Implemented the four read-only tools, persisted extracted lines for review-time calculation, and configured eight ERP roll products, with all 42 focused triage tests passing.
- [x] 4.2 Extend draft opening with ordered document checks, transactional draft creation and confirmation, and a conditional state update for concurrent confirmations. Preserve existing behavior when `documentoId` is absent. Implemented ordered document checks and atomic draft creation, with 5 HTTP compatibility cases and 16 document confirmation integration cases passing.
- [x] 4.3 Run the focused tests from Red, including the affected PostgreSQL scenarios. Record results and pause for Refactor approval. Ran each focused suite, the full unit suite (1,740 tests), typecheck, lint, and three PostgreSQL suites (44 tests), and recorded the results for review.

## 5. Implementation (Refactor)

- [x] 5.1 Review the changed code for clarity and reuse while preserving the specified behavior, transaction boundary, and module isolation. Rerun the affected suites and pause for Consolidation approval. Simplified draft persistence and triage review, restored legacy customer tool validation, and verified 126 focused cases, 1,740 unit tests, and 81 PostgreSQL integration tests.

## 6. Implementation (Consolidation)

- [x] 6.1 Run the implementation gates and record the results. Formatting, build, integration (248 tests in 18 files), and the container smoke test (5 migrations and 4 endpoints) passed. `verify` and coverage each ran 1,800 tests in 98 files, with 1,799 passing and one failing because the generated Claude Code skill mirror is missing. The coverage run emitted no percentages. Typecheck, lint, the 3 architecture tests, OpenAPI consistency, and strict OpenSpec validation (30 items) passed.
- [x] 6.2 Ran the manual check on December 9, 2026 in the local portal with the `develop` frontend including FRONT-08, the backend from this branch, and the live model. All five synthetic PDFs produced the expected results. They covered a complete order, a customer identified by name alone with unit synonyms, an order for a customer with an expired contract, quantities at the limit, and an order with no catalog matches. Confirming the complete order created a new draft alongside another open draft for the same customer, with ERP table prices. The run led to observation calibration decisions A, B, and C.
- [x] 6.3 Write `docs/changes/add-order-draft-from-document.md`. Run `citi-code-review` and `/review` and report the findings. Created the change summary and index entry and recorded both reviews against origin/develop, with four blocking findings, five suggestions, and two follow-ups.
- [ ] 6.4 Prepare the stacked implementation PR text. Record that S3T03 was merged before implementation started, list the ERP roll products (unit RL, decided by the PM) in the PR, and include the FRONT-08 and E08 handoff with the roll message mapping. Request PM review.

## PM review (09/12)

- [x] Order alert categories only in `pedido.alertas`; `posicao` on the alerts, set for item alerts and null for order alerts.
- [x] Item rules in the response contract: whole quantity from 1 to 9999, product and quantity for resolved items, null quantity for items to review, two or more lines for `CONFIRMAR_SOMA`; non-blank `trecho_no_documento`.
- [x] Extraction prompt: one item per printed line, `trecho_no_documento` and `preco_unitario_no_documento_centavos`.
- [x] Seller-facing `detalhe` of customer alerts and steps in Brazilian Portuguese (PM decision); `CONTRATO_VENCIDO` with the S3T10 text.
- [x] `OPEN_DRAFT_PROBLEM_TYPES` for the document problem types.
- [ ] Runtime (stacked PR): `documentoId` in the router, `pedido` filled for `PEDIDO`, the alerts with `posicao`, and the repeated lines joined in `CONFIRMAR_SOMA`.

## 7. Adapt to the S3T14 agent structure (PM guidance, 09/12)

- [x] 7.1 Update design decision 3, the document triage delta, and the change summary. Run `pnpm spec:validate`.
- [x] 7.2 Red: adjust the IA-03 test doubles and add the cases for the single tool list, the refusal outside order extraction, the new attempt rule, and nine searches in one round. Run the tests and record the failures.
- [x] 7.3 Green: move the four tools to the allowed list, add their handlers, return `itensPropostos` from the agent, carry the classification observations, ask for the searches in one reply, and remove the replaced code.
- [x] 7.4 Run the implementation gates and record the results.
