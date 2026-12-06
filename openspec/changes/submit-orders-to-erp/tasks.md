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
- [x] 7.2 Write the change summary and propose ADR-0007, including the bounded reconciliation scan and the PM decision on acceptance.
- [x] 7.3 Archive integrate-distrilux-erp on 2026-12-03, sync 11 ERP integration requirements and two monetary requirements, and mark the change shipped.
- [ ] 7.4 Confirm the live order sort direction using populated pages. On 2026-12-03, two authenticated reads of GET /v1/pedidos (pages 1 and 2, size 10) returned zero orders. Sorting remains unverified.
- [x] 7.5 Final gates on 2026-12-03: format:check passed; verify passed after correcting Refactor lint (994 unit tests, 3 architecture tests, 17 strict OpenSpec validations); test:coverage passed (994 tests); test:integration passed (113 tests); build passed; test:container passed (Node v22.23.2, migrations and production smoke test). Local gates used Node v26.13.1.

## 8. Part 2 — Review corrections

- [x] 8.1 Document key rotation and the pricing follow-ups. OpenSpec strict validation passed on 2026-12-03.
- [x] 8.2 Record Red on 2026-12-03: pnpm exec vitest run src/modules/orders/orders-submission.test.ts produced 10 passing tests and one expected failure. A reconciled retry blocked by credit retained its original key.
- [x] 8.3 Apply the rotation. On 2026-12-03, 54 focused submission and credit tests passed, including stale-lock restoration.
- [x] 8.4 Final review gates on 2026-12-03: `pnpm format:check`, `pnpm verify` (996 unit tests, 3 architecture tests, 17 strict OpenSpec validations), `pnpm test:coverage` (996 tests), `pnpm test:integration` (114 tests), `pnpm build`, and `pnpm test:container` (Node v22.23.2) all passed. Local gates used Node v26.13.1.

## 9. Part 1 — Review corrections and PM decisions (Luana, PR #37)

- [x] 9.1 Red on 2026-12-03: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 10 expected assertion failures and 20 passing tests (30). The failures: the published motivo pattern, compiled from openapi.json, rejected its own example; the empty body was accepted and not required; the 200 used the generic Order; PRECOS_NAO_CONFERIDOS, PRODUTO_INDISPONIVEL, and ENVIO_NAO_PERMITIDO were missing; the 409 did not describe the price check; RASCUNHO had no answer in the status partition. Not-implemented skeletons kept the failures on assertions.
- [x] 9.2 Green on 2026-12-03: the motivo regex without a flag, the required body and its examples, OrderSubmitted, JA_EM_ENVIO with statusPedido ENVIANDO, ENVIO_NAO_PERMITIDO with the three finance statuses, PRECOS_NAO_CONFERIDOS, PRODUTO_INDISPONIVEL, the price check in the 409, and openapi.json regenerated with `pnpm openapi:generate`. The same command reported 30 passed. Typecheck clean.
- [x] 9.3 Design and spec: the response table, the status partition, the note that APROVADO is not accepted before the approved total is recorded, the price check, the regex flag rule, and the open question on an order with no items (proposal 422 PEDIDO_SEM_ITENS, not implemented). The text that justified the wide JA_EM_ENVIO enum and the open question on the conflict code were removed.
- [x] 9.4 Published OrderSubmitted refused every order (allOf with `additionalProperties: false` on the delta branch), found with ajv by the developer. Red on 2026-12-03: two new tests validate against the generated openapi.json with ajv 8.20.0 (now a devDependency, the version already in the lockfile): every published example against its schema, and OrderSubmitted with the 200 example as a positive case plus RASCUNHO, numeroErp null, empty numeroErp, and an extra field as refusals. `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts`: 2 failed, 30 passed (32); the example test found exactly one invalid example, the 200 of the submission. The same example test run on the openapi.json of `393e2a2` also refuses the ERP_RECUSOU example, the earlier pattern defect.
- [x] 9.5 Green on 2026-12-03: OrderSubmitted built as a flat strict object with the Order fields (no allOf), openapi.json regenerated. The same command reported 32 passed. Typecheck clean.
- [x] 9.6 Provisional 422 PEDIDO_SEM_ITENS (Luana's review, waiting for the PM). Red on 2026-12-03: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 2 failed and 32 passed (34): the published OrderEmptyProblem did not exist (ajv could not resolve its reference), and the 422 description did not list the code or the order of the checks.
- [x] 9.7 Green on 2026-12-03: OrderEmptyProblem with no extra fields, the 422 description with five codes and the check after the status and before the lock, the emptyOrder example, openapi.json regenerated. The same command reported 34 passed; the example test validated the new example against its schema.
- [x] 9.8 Exceeded deadline qualified: the 502 said "deadline exceeded" without saying it applies only after the ERP create call, while the design answers a deadline exhausted before it with 503 CREDITO_NAO_CONFERIDO. Red on 2026-12-03: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 1 failed and 34 passed (35); the published 502 description did not qualify the deadline.
- [x] 9.9 Green on 2026-12-03: the 502 description says the deadline counts after the ERP create call and that before it the answer is 503 CREDITO_NAO_CONFERIDO; the 503 description says the same from its side; the spec's "Uncertain send outcome" scenario qualifies the deadline and a new scenario covers the deadline before the create call. openapi.json regenerated; the same command reported 35 passed.
- [x] 9.10 Final gates on 2026-12-04 with Node v26.13.1, one at a time on a shared machine: `pnpm format:check` passed; `pnpm verify` passed (1067 unit tests, 3 architecture tests, 17 strict OpenSpec validations, openapi:check, and skills:check); `pnpm test:coverage` passed (1067 tests); `pnpm build` passed.

## 10. Part 2 — Runtime for the contract decisions

- [x] 10.1 Red on 2026-12-03: `pnpm exec vitest run src/modules/orders/orders-submission.test.ts` reported 15 failed and 22 passed (37). The failures: AGUARDANDO_FINANCEIRO, APROVADO, and RECUSADO answered JA_EM_ENVIO instead of ENVIO_NAO_PERMITIDO (also without items); RASCUNHO, BLOQUEADO_POR_CREDITO, and ERRO_DE_ENVIO without items took the lock instead of answering PEDIDO_SEM_ITENS; a failed price read answered CREDITO_NAO_CONFERIDO instead of PRECOS_NAO_CONFERIDOS; a missing or inactive product ended in 503 instead of 422 PRODUTO_INDISPONIVEL, without the ERRO_DE_ENVIO rotation. The passing tests guard behavior that must not change: a sent order (also without items) returns 200 without ERP calls, a send in progress (also without items) answers JA_EM_ENVIO, reconciliation skips the price check, the confirmed total check, and the deadline before (503) and after (502) the create call. A first run counted the send in progress as a stale lock because the fixture's timestamp was old; the two tests now lock it at the current time.
- [x] 10.2 Green on 2026-12-03: `submitOrder` runs the checks in the documented order with numbered comments; ENVIO_NAO_PERMITIDO for the finance statuses; PEDIDO_SEM_ITENS before the lock, only for the statuses that acquire it; PRECOS_NAO_CONFERIDOS for a failed price read; PRODUTO_INDISPONIVEL with produtos for a missing or inactive product, and RASCUNHO with a new key when the order came from ERRO_DE_ENVIO (a separate trigger from the reconciliation rotation); the recomputed total always compared with the required totalConfirmadoCentavos. The router validates the 200 with OrderSubmitted. The same command reported 37 passed; `pnpm exec vitest run src/modules/orders src/shared/erp --exclude '**/*.integration.test.ts'` reported 268 passed (7 files). Typecheck and lint clean.
- [x] 10.3 Router guard: a submission without a body or without totalConfirmadoCentavos answers 400 (40 router tests passed). The integration fixture now sends the saved total, and its finance-status test expects ENVIO_NAO_PERMITIDO; not run yet (test:integration is a heavy gate).
- [x] 10.4 ADR-0007: the order of the checks, the PM decisions of 2026-12-03, and the response table; the reconciliation, retries, idempotency, and the unverified GET /v1/pedidos ordering are kept.
- [x] 10.5 Lock race: a failed conditional lock answered JA_EM_ENVIO with statusPedido ENVIANDO when the reread order was still in a lock status (for example RASCUNHO after a concurrent item save), a status it did not have. Red on 2026-12-03: `pnpm exec vitest run src/modules/orders/orders-submission.test.ts -t "lock race"` reported 2 failed and 3 passed (5): the draft was not locked again (the lock ran once, not twice). The three passing tests guard the reread that already existed: an order sent between the read and the lock returns 200 with its numeroErp (double click), one in finance answers ENVIO_NAO_PERMITIDO, and one really in ENVIANDO answers JA_EM_ENVIO.
- [x] 10.6 Green on 2026-12-03: after a failed lock, the order is read once and steps 1 and 2 run again with its current status (`resolveSubmissionStatus`): 200 for ENVIADO_AO_ERP, ENVIO_NAO_PERMITIDO for the finance statuses, JA_EM_ENVIO for ENVIANDO, PEDIDO_SEM_ITENS for an order emptied meanwhile; a lock status tries the lock one last time, and a second failure answers JA_EM_ENVIO. No loop. `pnpm exec vitest run src/modules/orders src/shared/erp --exclude '**/*.integration.test.ts'` reported 275 passed (7 files). Typecheck and lint clean.
- [x] 10.7 Final gates on 2026-12-04 with Node v26.13.1, one at a time on a shared machine: `pnpm format:check` passed; `pnpm verify` passed (1067 unit tests, 3 architecture tests, 17 strict OpenSpec validations, openapi:check, and skills:check); `pnpm test:coverage` passed (1067 tests); `pnpm test:integration` passed (114 tests); `pnpm build` passed.

## 11. "Done when" against the test ERP

- [x] 11.1 Verified on 2026-12-03 at 20:13 against the test ERP, with a real order of customer C0014 (one item, R$ 79,00):
  - first `POST /pedidos/{id}/enviar`: 200, status ENVIADO_AO_ERP, numeroErp 70024, 6095 ms;
  - second `POST` after the first one finished, with the same body: 200, the same numeroErp 70024, 1270 ms;
  - a read of the ERP order list afterwards found exactly one order with that referenciaPortal.
  - This manual check is sequential. The concurrent double click (a second request while the first is still in the ERP create) is covered against PostgreSQL and a simulated ERP by "calls the ERP once for two concurrent submissions" in `src/modules/orders/orders-credit.integration.test.ts`: the second request answers 409 JA_EM_ENVIO and the ERP create runs once.
  - Not measured: whether the second request made any ERP call. The ERP client logs only errors, so its traffic on a success is not recorded.
- [x] 11.2 An earlier attempt on 2026-12-03 used customer C9001, which exists only in the portal database: the ERP answered 404 for the customer, and the submission answered 422 CLIENTE_NAO_ATIVO with statusCliente NAO_ENCONTRADO. It was the first run of the NAO_ENCONTRADO_NO_ERP to NAO_ENCONTRADO mapping against the real ERP instead of a test double.
- [x] 11.3 The one-off verification scripts were not kept in the repository; this record is the evidence.

## 12. Part 2 — Review corrections (Bia, 2026-12-05)

- [x] 12.1 Red on 2026-12-05: three new tests in `src/modules/orders/orders-submission.test.ts`. `pnpm exec vitest run src/modules/orders/orders-submission.test.ts`: 3 failed, 69 passed (72). A 422 after an inconclusive scan and a 422 after an unanswered attempt both moved the order to RASCUNHO with a new key instead of keeping ERRO_DE_ENVIO with the original key; a deadline that passed while the lock was confirmed for the create answered 502 ERRO_DE_ENVIO, with no ERP create, instead of 503 CREDITO_NAO_CONFERIDO.
- [x] 12.2 Green: the ERP 422 rotates the key only after a single create attempt with no inconclusive scan; otherwise the order stays in ERRO_DE_ENVIO with the original key and the history reason states that the ERP refused the order and the previous send could not be confirmed. The deadline is checked after the lock is read for each create attempt, before the attempt is counted. Refactor: no code change. A side effect on the safe side: a 422 after a 429 attempt also keeps ERRO_DE_ENVIO, although the 429 created nothing.
- [x] 12.3 Contract text on the contract branch (PR #37): the 422 description and the "ERP rejection" scenarios. This branch carries the same spec scenarios, the design note, ADR-0007, and the change summary.
- [x] 12.4 Gates on 2026-12-05 in a cloud container with Node v22.23.5: `pnpm format:check` passed; `pnpm verify` passed (1070 unit tests); `pnpm test:coverage` passed (1070 tests); `pnpm build` passed. `pnpm test:integration` could not run there (no container runtime); the developer runs it locally before the push.

## 13. Part 1 — PM review corrections (PR #37, 2026-12-05)

- [x] 13.1 Spec and design aligned with the published contract and with Part 2: the scenarios of "Inconclusive reconciliation keeps the order locked", "Rotate the key when a reconciled retry becomes editable", and "ERP order matches the portal items" brought over from the Part 2 branch, plus the stale ENVIANDO takeover, a failure after the ERP number was saved, and a deadline exhausted while reading prices (Luana's three points on PR #37, 2026-12-05).
- [x] 13.2 Red: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 4 failed and 41 passed (45): the 502 did not say the ERP number may already be saved, the 503 and 502 sent a deadline during the price read to CREDITO_NAO_CONFERIDO, the 409 did not document the stale ENVIANDO takeover, and totalAnteriorCentavos and PRODUTO_INDISPONIVEL produtos[].produto had no description.
- [x] 13.3 Green: the 409, 502, and 503 descriptions and the two field descriptions, openapi.json regenerated with `pnpm openapi:generate`. The same command reported 45 passed.
- [x] 13.4 Final gates on 2026-12-05: format:check, verify (999 unit tests, 3 architecture tests, 17 strict OpenSpec validations), test:coverage (999 tests), and build passed. No database change, so test:integration was not rerun (104 passed at 7401b5c).
- [x] 13.5 Part 2: behavior tests for the new scenarios "Failure after the ERP number was saved" and "Deadline exhausted while reading prices" (and, if Part 2 has none, "Stale submission is taken over").
- [x] 13.6 422 PEDIDO_SEM_ITENS confirmed by the PM on 2026-12-05: the provisional marks were removed from the design and from the schema comment. No contract change; openapi.json unchanged.

## 14. Part 2 — PM review (PR #40, 2026-12-05)

- [x] 14.1 develop merged after #37 (squash): openapi.json, the orders schemas and OpenAPI, and the spec and design taken from develop, where they already carried Part 2's text; tasks merged with the PM review section renumbered as 13.
- [x] 14.2 Task 13.5: two behavior tests in `src/modules/orders/orders-submission.test.ts` ("order submission: contract review scenarios"): a deadline that runs out while reading prices answers 503 PRECOS_NAO_CONFERIDOS, and a failure after the ERP number was saved answers 502 while the order stays ENVIADO_AO_ERP, a new submission returning it with no second create. The behavior already existed, so both passed at once; breaking `throwPreCreateFailure` and the finalized-after-create branch on purpose made both fail (2 failed), and restoring the code brought back 74 passed. In the deadline test, the clock reaches the deadline during the price read and the double refuses the read as the ERP client does ("does not start a read whose deadline has already passed", `src/shared/erp/erp-client.test.ts`). "Stale submission is taken over" was already covered by "rotates the key when a reconciled stale send restores its editable history status" and the inconclusive-scan tests for a stale ENVIANDO in the same file.
- [x] 14.3 PEDIDO_SEM_ITENS confirmed by the PM: the provisional marks removed from ADR-0007, the `resolveSubmissionStatus` JSDoc, and the test name.
- [x] 14.4 Security probe against the running API with PostgreSQL and the test ERP for reads only (no ERP create): no session 401; FINANCEIRO and ADMINISTRADOR 403; a salesperson outside the portfolio and a missing order get the same 404; malformed id, extra field, missing body, and a negative total 400; none of them changed the order. A stale confirmed total answered 409 PRECOS_MUDARAM and restored RASCUNHO. The server log had only request id, method, URL, and status, with no ERP key, password, cookie, e-mail, CNPJ, name, or body.
- [x] 14.5 Luana's request on PR #40 (2026-12-05), run with the PM's approval: two direct `POST /v1/pedidos` calls to the test ERP with the same Idempotency-Key and payload both returned order 70033, `GET /v1/pedidos` held one order with that referenciaPortal, and the same key with a different quantity answered 409. Recorded in ADR-0007; whether the ERP checks its 422 before the key stays unverified. The one-off script was not kept in the repository.
