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

- [ ] 3.1 Add routing, role and portfolio enforcement, and request/response validation.
- [ ] 3.2 Implement the submission lock, reconciliation, retry and deadline handling, ERP submission, and state transitions.
- [ ] 3.3 Map statusClienteErp to the public statusCliente, including NAO_ENCONTRADO_NO_ERP to NAO_ENCONTRADO.
- [ ] 3.4 Add runtime and integration coverage for the documented outcomes.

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

## 7. Part 1 — Review corrections and PM decisions (Luana, PR #37)

- [x] 7.1 Red on 2026-12-03: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 10 expected assertion failures and 20 passing tests (30). The failures: the published motivo pattern, compiled from openapi.json, rejected its own example; the empty body was accepted and not required; the 200 used the generic Order; PRECOS_NAO_CONFERIDOS, PRODUTO_INDISPONIVEL, and ENVIO_NAO_PERMITIDO were missing; the 409 did not describe the price check; RASCUNHO had no answer in the status partition. Not-implemented skeletons kept the failures on assertions.
- [x] 7.2 Green on 2026-12-03: the motivo regex without a flag, the required body and its examples, OrderSubmitted, JA_EM_ENVIO with statusPedido ENVIANDO, ENVIO_NAO_PERMITIDO with the three finance statuses, PRECOS_NAO_CONFERIDOS, PRODUTO_INDISPONIVEL, the price check in the 409, and openapi.json regenerated with `pnpm openapi:generate`. The same command reported 30 passed. Typecheck clean.
- [x] 7.3 Design and spec: the response table, the status partition, the criticos.md note, the price check, the regex flag rule, and the open question on an order with no items (proposal 422 PEDIDO_SEM_ITENS, not implemented). The text that justified the wide JA_EM_ENVIO enum and the open question on the conflict code were removed.
- [x] 7.4 Published OrderSubmitted refused every order (allOf with `additionalProperties: false` on the delta branch), found with ajv by the developer. Red on 2026-12-03: two new tests validate against the generated openapi.json with ajv 8.20.0 (now a devDependency, the version already in the lockfile): every published example against its schema, and OrderSubmitted with the 200 example as a positive case plus RASCUNHO, numeroErp null, empty numeroErp, and an extra field as refusals. `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts`: 2 failed, 30 passed (32); the example test found exactly one invalid example, the 200 of the submission. The same example test run on the openapi.json of `393e2a2` also refuses the ERP_RECUSOU example, the earlier pattern defect.
- [x] 7.5 Green on 2026-12-03: OrderSubmitted built as a flat strict object with the Order fields (no allOf), openapi.json regenerated. The same command reported 32 passed. Typecheck clean.
- [x] 7.6 Provisional 422 PEDIDO_SEM_ITENS (Luana's review, waiting for the PM). Red on 2026-12-03: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 2 failed and 32 passed (34): the published OrderEmptyProblem did not exist (ajv could not resolve its reference), and the 422 description did not list the code or the order of the checks.
- [x] 7.7 Green on 2026-12-03: OrderEmptyProblem with no extra fields, the 422 description with five codes and the check after the status and before the lock, the emptyOrder example, openapi.json regenerated. The same command reported 34 passed; the example test validated the new example against its schema.
- [x] 7.8 Exceeded deadline qualified: the 502 said "deadline exceeded" without saying it applies only after the ERP create call, while the design answers a deadline exhausted before it with 503 CREDITO_NAO_CONFERIDO. Red on 2026-12-03: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 1 failed and 34 passed (35); the published 502 description did not qualify the deadline.
- [x] 7.9 Green on 2026-12-03: the 502 description says the deadline counts after the ERP create call and that before it the answer is 503 CREDITO_NAO_CONFERIDO; the 503 description says the same from its side; the spec's "Uncertain send outcome" scenario qualifies the deadline and a new scenario covers the deadline before the create call. openapi.json regenerated; the same command reported 35 passed.
- [x] 7.10 Final gates (format:check, verify, test:coverage, build), one at a time on a shared machine. 2026-12-05, at 7401b5c, in the PM review: format:check, verify (995 unit tests, 3 architecture tests, strict OpenSpec), test:coverage (995 tests), build, and test:integration (104 tests) passed.

## 8. Part 1 — PM review corrections (PR #37, 2026-12-05)

- [x] 8.1 Spec and design aligned with the published contract and with Part 2: the scenarios of "Inconclusive reconciliation keeps the order locked", "Rotate the key when a reconciled retry becomes editable", and "ERP order matches the portal items" brought over from the Part 2 branch, plus the stale ENVIANDO takeover, a failure after the ERP number was saved, and a deadline exhausted while reading prices (Luana's three points on PR #37, 2026-12-05).
- [x] 8.2 Red: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 4 failed and 41 passed (45): the 502 did not say the ERP number may already be saved, the 503 and 502 sent a deadline during the price read to CREDITO_NAO_CONFERIDO, the 409 did not document the stale ENVIANDO takeover, and totalAnteriorCentavos and PRODUTO_INDISPONIVEL produtos[].produto had no description.
- [x] 8.3 Green: the 409, 502, and 503 descriptions and the two field descriptions, openapi.json regenerated with `pnpm openapi:generate`. The same command reported 45 passed.
- [x] 8.4 Final gates on 2026-12-05: format:check, verify (999 unit tests, 3 architecture tests, 17 strict OpenSpec validations), test:coverage (999 tests), and build passed. No database change, so test:integration was not rerun (104 passed at 7401b5c).
- [ ] 8.5 Part 2: behavior tests for the new scenarios "Failure after the ERP number was saved" and "Deadline exhausted while reading prices" (and, if Part 2 has none, "Stale submission is taken over").
- [x] 8.6 422 PEDIDO_SEM_ITENS confirmed by the PM on 2026-12-05: the provisional marks were removed from the design and from the schema comment. No contract change; openapi.json unchanged.
