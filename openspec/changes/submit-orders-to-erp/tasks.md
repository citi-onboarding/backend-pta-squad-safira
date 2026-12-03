## 1. Part 1 — OpenSpec

- [x] 1.1 Write the proposal, design, and scenarios, including the HTTP translation of the BACK-07 customer status.
- [x] 1.2 Validate the change with OpenSpec strict mode and record the date and result. 2026-12-03: strict validation passed.

## 2. Part 1 — Contract

- [x] 2.1 Write and run the contract tests first. 2026-12-03: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 9 passing tests and 7 expected assertion failures. The submit route and public customer status are missing, and the PUT 409 omits the two submission statuses.
- [x] 2.2 Define the submit request and problem schemas, document the POST and PUT responses with examples, and regenerate openapi.json.
- [x] 2.3 Re-run the contract tests. 2026-12-03: 20 passed with `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts`.
- [x] 2.4 Run the final gates. Results on 2026-12-03 with Node v26.13.1:

  - `pnpm format:check`: passed after formatting.
  - `pnpm verify`: passed (950 unit tests, 3 architecture tests, and 16 strict OpenSpec validations).
  - `pnpm test:coverage`: passed (950 tests).
  - `pnpm build`: passed.
  - OpenAPI scope check against origin/feat/orderCreditCheck-impl: only the submit POST, the existing PUT 409 description, and eight components referenced by the submit POST changed.

## 3. Part 2 — Runtime

- [x] 3.1 Add routing, role and portfolio enforcement, and request/response validation.
- [x] 3.2 Implement the submission lock, reconciliation, retry and deadline handling, ERP submission, and state transitions.
- [x] 3.3 Map statusClienteErp to the public statusCliente, including NAO_ENCONTRADO_NO_ERP to NAO_ENCONTRADO.
- [x] 3.4 Add runtime and integration coverage for the documented outcomes.

- Red (2026-12-03): strict OpenSpec validation passed. Router tests (`pnpm exec vitest run src/modules/orders/orders.router.test.ts`): 36 passed, 2 expected failures (404 instead of 403). Focused PostgreSQL integration tests (`pnpm exec vitest run --config vitest.integration.config.ts src/modules/orders/orders-credit.integration.test.ts -t "order submission with a simulated ERP"`): 5 expected failures because the submission route returned 404, 6 unrelated tests skipped. The ERP was simulated.

- Extended unit Red (2026-12-03): `pnpm exec vitest run src/modules/orders/orders-submission.test.ts src/shared/erp/erp-client.test.ts` reported 63 passing tests and 13 expected failures. Nine submission scenarios failed at the missing submission entry point, the translation test failed at the missing translator, and three ERP client tests showed that expired deadlines or excessive Retry-After waits did not prevent calls. No production implementation was changed in this run.

- Contract merge regression Red (2026-12-03): the focused PostgreSQL repeat-submission test failed as expected: the second POST returned 409 instead of 200. ERP traffic was simulated.

- Green (2026-12-03): focused router, service, and ERP tests passed (114 tests). The focused PostgreSQL file passed (15 tests) after giving each simulated ERP order a distinct number. Repeating a completed send returned the full order without further ERP calls. An overlapping send returned 409 ENVIANDO and called the ERP only once.
- Green gates on 2026-12-03 with Node v26.13.1: format:check, verify (994 unit tests and 3 architecture tests), test:coverage (994 tests), build, and test:integration (113 tests) passed. The first verify run identified obsolete test type assertions that were removed before the successful rerun. OpenAPI and the merged design and specification were unchanged. The Docker test:container also passed with Node v22.23.2, including image build, migrations, and the production smoke test.

## 4. Part 1 — Contract review corrections

- [x] 4.1 Publish the current order status as the full order status enum, allow uppercase letters within ERP rejection reasons, and document 401 and 404 explicitly (RN-08).
- [x] 4.2 Record the focused tests on 2026-12-03: Red had 18 passed and 3 expected failures. Green had 21 passed. Command: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts`.
- [x] 4.3 Re-run the final gates on 2026-12-03 with Node v26.13.1:
  - `pnpm format:check`: passed.
  - `pnpm verify`: passed (951 unit tests, 3 architecture tests, 16 strict OpenSpec validations).
  - `pnpm test:coverage`: passed (951 tests).
  - `pnpm build`: passed.
  - Generated OpenAPI scope against origin/feat/orderCreditCheck-impl: only the new submit POST, its eight referenced schemas, and the existing PUT 409 description differ.

## 5. Part 1 — Stale price confirmation

- [x] 5.1 Allow empty itens for stale total confirmation, document both response forms, and regenerate OpenAPI.
- [x] 5.2 Focused regression on 2026-12-03: Red had 21 passed and one expected empty-list failure. Green had 22 passed.
- [x] 5.3 Final gates on 2026-12-03 with Node v26.13.1: format:check passed, verify passed (976 unit tests, 3 architecture tests, 17 strict OpenSpec validations), test:coverage passed (976 tests), and build passed.

## 6. Part 1 — Idempotent success for sent orders

- [x] 6.1 Document the existing full Order response for repeat submissions, and the current states that return JA_EM_ENVIO.
- [x] 6.2 Focused contract tests on 2026-12-03: Red had 22 passed and two expected failures. Green had 24 passed.
- [x] 6.3 Final gates on 2026-12-03 with Node v26.13.1: format:check passed, verify passed (978 unit tests, 3 architecture tests, 17 strict OpenSpec validations), test:coverage passed (978 tests), and build passed.

## 7. Part 2 — Refactor and consolidation

- [x] 7.1 Separate retry attempts from ERP result persistence and recover the previous status through a single history lookup. On 2026-12-03, the focused Refactor suite passed (114 tests).
- [x] 7.2 Write the change summary and propose ADR-0006, including the bounded reconciliation scan and the PM decision on acceptance.
- [x] 7.3 Archive integrate-distrilux-erp on 2026-12-03, sync 11 ERP integration requirements and two monetary requirements, and mark the change shipped.
- [ ] 7.4 Confirm the live order sort direction using populated pages. On 2026-12-03, two authenticated reads of GET /v1/pedidos (pages 1 and 2, size 10) returned zero orders. Sorting remains unverified.
- [x] 7.5 Final gates on 2026-12-03: format:check passed; verify passed after correcting Refactor lint (994 unit tests, 3 architecture tests, 17 strict OpenSpec validations); test:coverage passed (994 tests); test:integration passed (113 tests); build passed; test:container passed (Node v22.23.2, migrations and production smoke test). Local gates used Node v26.13.1.

## 8. Part 2 — Review corrections

- [x] 8.1 Document key rotation and the pricing follow-ups. OpenSpec strict validation passed on 2026-12-03.
- [x] 8.2 Record Red on 2026-12-03: pnpm exec vitest run src/modules/orders/orders-submission.test.ts produced 10 passing tests and one expected failure. A reconciled retry blocked by credit retained its original key.
- [x] 8.3 Apply the rotation. On 2026-12-03, 54 focused submission and credit tests passed, including stale-lock restoration.
- [x] 8.4 Final review gates on 2026-12-03: `pnpm format:check`, `pnpm verify` (996 unit tests, 3 architecture tests, 17 strict OpenSpec validations), `pnpm test:coverage` (996 tests), `pnpm test:integration` (114 tests), `pnpm build`, and `pnpm test:container` (Node v22.23.2) all passed. Local gates used Node v26.13.1.
