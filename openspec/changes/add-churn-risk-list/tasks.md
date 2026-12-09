# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the churn-risk-list, customer-profile, and sales-dashboard specs, and the design for S3T05 (FRONT-10).
- [x] 1.2 Run `openspec validate --all --strict`.

## 2. Contract (first pull request)

- [x] 2.1 Red: developer writes contract tests for `GET /clientes-em-risco` (query parameters and responses), `POST /clientes-em-risco/{riscoId}/contato` (responses and the two 409 codes), the `ChurnRiskList`, `ChurnRiskListItem`, `ChurnRiskContact`, `ChurnRiskContactProblem`, and `CustomerChurnRisk` components, the examples parsed by their Zod schemas, `CustomerProfile.risco`, and the new description of `WeeklySummary.clientesEmRisco`; tests that compare a whole profile expect `risco: null`. Run them and confirm they fail for the expected reason.
- [x] 2.2 Green: write `risk.schemas.ts` and `risk.openapi.ts`, add `risco` to `customerProfileSchema` and `risco: null` to the profile, update the `clientesEmRisco` description, and register the risk OpenAPI in `scripts/generate-openapi.ts` and `scripts/check-openapi.ts`.
- [x] 2.3 Regenerate `openapi.json` with `pnpm openapi:generate`, run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, and `pnpm build`, and open the contract pull request to `develop` (PR #48).
- [x] 2.4 Record the runs. Red (3906557): 4 tests failed for the expected reason (no `risco` in the profile, no risk-count rule in the description) and `risk.openapi.test.ts` could not import the missing module; 41 passed. Green: the same files passed 56 of 56. Green found that zod-to-openapi 9.1.0 drops the null of a nullable named schema (`risco` and `contato` were published as plain `$ref`), so both use `z.union([schema, z.null()])`; it also fixed the field order expected by one Red test. Gates: `format:check` passed, `verify` 1179 tests passed, `test:coverage` passed, `build` passed, `test:integration` 144 passed, `openspec validate --all --strict` 22 of 22.

## 3. Red (implementation pull request)

- [x] 3.1 Developer writes unit tests for `addBusinessDays`: across a weekend, from a Saturday, and zero days.
- [x] 3.2 Developer writes service tests with an in-memory repository: latest calculation only, `ATIVO` only, `ALTO` and `MEDIO` only, order, filters, filter choices before the filters, salesperson portfolio and 403 on `vendedor`, revenue on the 365-day edges, last purchase, contact from an earlier calculation, deadline from the start of the run (three weeks in a row), late on the 6th business day, contact within the run, medium without deadline, `CONTATO_JA_REGISTRADO`, `RISCO_DESATUALIZADO` for each of its four cases (not the newest calculation, outside the latest calculation, `BAIXO`, client no longer `ATIVO`), and the 404.
- [x] 3.3 Developer writes router tests: 401 on both routes, 403 for the administrator and a salesperson without a code, 403 for a salesperson with `vendedor`, 403 for non-managers on the contact, 400 for an unknown parameter and a malformed `riscoId`, all with Problem Details, and responses parsed by the schemas.
- [x] 3.4 Developer writes tests for the profile risk (with and without a calculation, `BAIXO` shown, newest calculation wins) and for the dashboard counts (latest calculation, `ATIVO` only, same numbers as the list).
- [x] 3.5 Developer writes PostgreSQL integration tests for the list query, the conditional contact write, the profile risk, and the dashboard counts.
- [x] 3.6 Run the tests and confirm that they fail for the expected reason. The in-memory repository of 3.2 returns rows already limited to the latest calculation, `ATIVO`, and `ALTO`/`MEDIO`, with the start of the run computed; those rules live in the SQL and are covered by 3.5. Unit run (`business-date`, `risk`, `customers`): `risk.test.ts` and `risk.router.test.ts` cannot import the missing `risk.service.js` and `risk.router.js`; 7 failed (`addBusinessDays is not a function`, profile `risco` still null), 40 passed. Integration run (`risk`, `dashboard`, `seed`): 22 failed (the routes answer 404, the profile `risco` is null, the dashboard still counts each client's newest row: `alto: 2` instead of 0, `alto: 4` instead of 2, `medio: 16501` instead of 16500, no seed calculation); 21 passed, including the 404 for an unknown risk and the profile without a calculation, which pass by accident until the route exists.

## 4. Green

- [x] 4.1 Implement `addBusinessDays` and `PRAZO_CONTATO_DIAS_UTEIS`.
- [x] 4.2 Implement the risk repository (one query for the list), service, and router, and mount `/clientes-em-risco` in `create-app.ts`.
- [x] 4.3 Fill `CustomerProfile.risco` and change `latestRiskCounts()` to the latest calculation and `ATIVO` clients.
- [x] 4.4 Add C9005, the receivables, and the seed calculation to `prisma/seed.ts`.
- [x] 4.5 Run the tests until they pass. Green also fixed the Red fixtures: `ChurnRiskRecord` carries `motivoPrincipal`, the test helpers got typed options (lint removed the inline assertions), and the integration client status accepts `BLOQUEADO`. The same unit files passed 160 of 160 and the same integration files 43 of 43. Gates: `format:check` passed, `verify` 1345 tests passed, `test:coverage` passed, `build` passed, `test:integration` 176 passed, `openspec validate --all --strict` 23 of 23.

## 5. Refactor

- [x] 5.1 Review names, duplication, and logs (no client data in logs).
- [x] 5.2 Run the tests again after refactoring. The 409 problems moved to `staleRisk()` and `contactAlreadyRecorded()`; no log was added, so no client data is logged. The same unit files passed 188 of 188.

## 6. Consolidation

- [ ] 6.0 Archive only after `add-sales-dashboard-api` and `report-weekly-sales`, which create the `sales-dashboard` capability this change modifies.
- [x] 6.1 Write `docs/changes/add-churn-risk-list.md` with `docs/templates/change.md`, recording the open holiday question, and evaluate whether an ADR is needed.
- [x] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`, and `openspec validate --all --strict`. After the refactor: `format:check` passed, `verify` 1345 tests passed (includes `openspec validate --all --strict`), `test:coverage` passed, `build` passed, `test:integration` 176 passed.

## 7. Contract — review correction (PR #48, 2026-12-06)

- [x] 7.1 SDD: `RISCO_DESATUALIZADO` covers every risk that is not an item of the current list (not the client's newest calculation, outside the latest calculation, `BAIXO`, or client no longer `ATIVO`); spec scenario and design updated.
- [x] 7.2 Red: developer writes a contract test that the 409 of the contact and the `codigo` description name the four cases; run it and confirm it fails. `pnpm exec vitest run src/modules/risk/risk.openapi.test.ts`: 1 failed (the 409 description does not say "not an item of the current list"), 11 passed.
- [x] 7.3 Green: update the descriptions in `risk.openapi.ts` and `risk.schemas.ts`, regenerate `openapi.json`, and run the gates. The same command passed 12 of 12. Gates: `format:check` passed, `verify` 1180 tests passed, `test:coverage` passed, `build` passed, `test:integration` 144 passed.
- [x] 7.4 Align the change docs with PR #48 (`4b579ed`): task 2.3, `ChurnRiskContact` in the proposal, and the archive order.
- [x] 7.5 Final review of PR #48: scenarios for 401 on the contact, a malformed risk id, finance seeing every portfolio, and an empty filter; "on or after the start of the run"; any payment status in the revenue requirement; the revenue window and the RN-17 cutoff in the design; the four `RISCO_DESATUALIZADO` cases in the proposal and in task 3.2; `ChurnRiskContact` in task 2.1. Docs only: no code, contract, or `openapi.json` change.

## 8. Implementation — review hardening (2026-12-07)

- [x] 8.1 Red: the seed integration test expects the seed calculation at the start of the seed day in Recife (`T03:00:00.000Z`), because a calculation at 09:00 would be in the future when the seed runs before 09:00, and a contact recorded then would count as before the ALTO run. `pnpm exec vitest run --config vitest.integration.config.ts src/modules/risk src/modules/auth/seed.integration.test.ts`: 1 failed (`2026-12-06T12:00:00.000Z` instead of `2026-12-06T03:00:00.000Z`), 26 passed.
- [x] 8.2 Green: the seed writes the calculation at midnight in Recife. The same command passed 27 of 27.
- [x] 8.3 Scenarios that had no exact test now have one, all passing with the existing code: a portal order sent to the ERP without a receivable changes neither revenue nor last purchase; a newer MEDIO wins over an older ALTO in the profile; a client high on an earlier calculation and BAIXO in the latest is not listed; finance sees the same list as the sales manager; a contact without a session records nothing; a client that leaves the list between the check and the write answers `RISCO_DESATUALIZADO`.
- [x] 8.4 "How to test" run by hand on a local PostgreSQL with `pnpm db:seed` twice (2 seed risks, 4 receivables): the list, the contact (200, then 409 `CONTATO_JA_REGISTRADO`), the malformed id (400), the profile risk, the dashboard counts (`alto: 1, medio: 1`), the salesperson filter (403), the administrator (403), and no session (401). With 5,000 more clients and 100,000 risk rows the list of 2,500 items answered in about 0.28 s after the first request, and `EXPLAIN ANALYZE` uses the indexes on `RiscoChurn` (`calculadoEm, faixa` and `clienteId, calculadoEm`), `Titulo` (`clienteId, vencimento`), and `Cliente` (primary key), with no sequential scan on large tables.

## 9. Implementation — review of PR #53 (2026-12-07)

- [x] 9.1 SDD: last purchase follows the churn dataset (an order dated by its earliest receivable; a later installment or a credit note does not move it), decided by Gabriel; the contact check and write are one conditional statement; the seed writes no calculation when a real one exists; the revenue window is "365 days before today" in the design. Spec scenarios, design, and the `ultimaCompraEm` description updated.
- [x] 9.2 Red: integration tests for the last purchase with a later installment and a credit note, the conditional contact write refusing a blocked client, and the seed with a real calculation; unit tests for the service reading the risk again when the write records nothing and answering from the written risk. Run them and confirm they fail for the expected reason. Unit (`src/modules/risk`, no integration): 5 failed (the `ultimaCompraEm` description, `recordContact` without the calculation, the service answering `CONTATO_JA_REGISTRADO` without reading the risk again), 55 passed. Integration (`src/modules/risk` and the seed test): 3 failed (the last purchase followed the credit note issued today instead of the most recent order; the write recorded a contact on the four stale risks; the seed wrote 2 rows over a real calculation), 26 passed.
- [x] 9.3 Green: change the last-purchase query, the contact write and the item read by risk id, and the seed; regenerate `openapi.json` (only the `ultimaCompraEm` description changes). The same unit run passed 60 of 60 and the same integration run 29 of 29.
- [x] 9.4 Run the gates. `format:check` passed, `verify` 1348 tests passed, `test:coverage` passed, `build` passed, `test:integration` 180 passed.

## 10. Implementation — merge of develop and second review of PR #53 (2026-12-08)

- [x] 10.1 Merge `develop` (#55 seeds Juliana with C9003 and C9004). Patrícia's seed client moves from C9003 to C9005 in the seed, its receivables, the seed risk, the seed test, and the docs; Juliana's clients get no seed risk and her list is empty.
- [x] 10.2 SDD (PM review): the last purchase goes back to the largest `emissao`, the same rule as the profile, and the per-order scenarios leave the spec; a week without a row ends the ALTO run, and seed rows do not count once a real calculation exists; `VERSAO_MODELO_SEED` and `addDays` in `src/shared`.
- [x] 10.3 Red: integration tests for the last purchase equal to the profile's day, the run that a week without a row ends, and the run that ignores the seed row; unit tests for `addDays`, `VERSAO_MODELO_SEED`, and the `ultimaCompraEm` description; the router tests of the contact and of the filters now check the contact and the filtered ids (Bia's review; they pass with the current code). Unit (`src/modules/risk`, `src/shared/credit`, `src/shared/churn`, no integration): 4 failed (the `ultimaCompraEm` description, `addDays` missing three times) and `model-version.test.ts` did not load (module missing), 101 passed. Integration (`src/modules/risk`, `src/modules/dashboard`, and the seed test, run with the constant in place to see the reasons): 2 failed (the last purchase was the oldest first issue of order PE-1 instead of today; foco's deadline 2026-11-16 instead of 2026-11-30, and icone's 2026-11-09 instead of 2026-11-16), 47 passed.
- [x] 10.4 Green: last-purchase query back to `MAX(emissao)`; the run counts the distinct calculations (seed rows left out once a real one exists) and ends at the newest one without an ALTO row of the client; `VERSAO_MODELO_SEED` used by the seed and the list; `addDays`; the `ultimaCompraEm` description and `openapi.json` back to their text before the review (no diff from 2a1a96c); the outdated comments in `dashboard.repository.ts` and `risk.service.ts`. The same unit run passed 106 of 106 and the same integration run 49 of 49; `verify` passed with 1352 tests.
- [x] 10.5 Refactor: `addDays` in the risk window, the dashboard (its local copy removed), and the seed; `maisRecenteDoCliente` and the `NOT EXISTS` of the contact write removed, because a risk in the latest calculation is always the client's newest row (its unit case merged into "outside the latest calculation"). The run lateral now filters `r.faixa = 'ALTO'` inside its `WHERE`, so it runs only for ALTO rows. Checked on PostgreSQL 17 with 5,000 clients, 94,819 risk rows over 20 calculations, and 100,000 receivables: 3,048 items in about 0.23 s, the same as the query of 31e0af6 (about 0.22 s). With PostgreSQL's default JIT on, both take about 0.6 to 0.7 s because of the JIT compile, not the query. `verify` passed with 1351 tests.
- [x] 10.6 Run the gates. `format:check` passed, `verify` 1351 tests passed, `test:coverage` passed (99.1% statements, 95.6% branches), `build` passed, `test:integration` 182 passed (14 files).

## 11. DistriLux answers of 2026-12-08 (PM)

- [x] 11.1 Question 20: the contact deadline is 2 business days; the salesperson records the attempt for a client of their portfolio, and the sales manager for any client.
- [x] 11.2 Question 20: the contact carries `resultado` (`ResultadoContato`) and `proximaAcao`, in an additive migration with nullable columns; `CLIENTE_PERDIDO` is the "lost client" mark of question 18.
