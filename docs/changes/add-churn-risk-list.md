---
change_id: add-churn-risk-list
date: 2026-12-07
status: in-progress
owners: [Gabriel Freitas de Albuquerque]
tags: [churn-risk, api, dashboard, customer-profile, seed, front-10]
related_adrs: []
openspec_change: openspec/changes/add-churn-risk-list/
---

# Churn-risk list API (FRONT-10, S3T05)

## Objective

Give the sales manager, finance, and each salesperson the list of clients at high and medium churn risk of the latest calculation (US-027), with revenue, last purchase, and the contact deadline, and let the salesperson or the sales manager record the contact attempt with its outcome and next action (question 20, answered on 2026-12-08).

## Change made

- `GET /clientes-em-risco` and `POST /clientes-em-risco/{riscoId}/contato` in the new `risk` module (router, service, repository), on the contract of PR #48.
- The list comes from one SQL query. Per client, `LATERAL` joins read the receivables (the last purchase and the sum issued in the 365-day window), the most recent contact of any calculation with the user's name, and the start of the current ALTO run: the oldest ALTO row after the newest calculation in which the client was not ALTO (another band or no row). Seed rows do not count while a real calculation exists.
- `calculadoEm` is a timestamp without time zone holding UTC. The repository sends it as text and converts it in UTC, so the comparison does not depend on the session time zone.
- The service decides the portfolio (RN-08), the filters, the filter choices (computed before the filters), the order (ALTO, probability, `razaoSocial` with the pt-BR collation, client id), the deadline, and the late flag.
- `addBusinessDays` in `src/shared/credit/business-date.ts` and `PRAZO_CONTATO_DIAS_UTEIS = 5` in `risk.service.ts`.
- The last purchase is the largest `emissao` of the client's receivables, the same rule as the profile's `ultimoPedidoEm` (PM review of PR #53).
- `VERSAO_MODELO_SEED` in `src/shared/churn/model-version.ts`, used by the seed and the list; `addDays` next to `addBusinessDays`, used by the risk window, the dashboard, and the seed.
- The contact is one conditional `UPDATE` that checks the whole list rule (latest calculation, the client's newest row, `ALTO` or `MEDIO`, `ATIVO` client, no contact) and writes in the same statement. When it writes nothing, the service reads the risk again and answers `RISCO_DESATUALIZADO` before `CONTATO_JA_REGISTRADO`. The answer is read by the risk id, so it describes the written row.
- `CustomerProfile.risco` reads the client's newest `RiscoChurn` row.
- `latestRiskCounts()` on the dashboard counts the ATIVO clients of the latest calculation. It still returns that calculation's time when no ATIVO client is in it.
- Seed: client C9005 (Patrícia's; C9003 and C9004 are Juliana's, from `seed-second-salesperson`, and get no seed risk), four ERP receivables for C9001 and C9005, and one calculation with `versaoModelo = "seed"` at midnight in Recife on the seed day, never later than the run (an upsert, so a second run on the same day keeps a recorded contact). The seed writes no calculation when a real one (`versaoModelo` other than `"seed"`) exists, so it never hides the model's list.

## Resulting behavior

- The list shows only ATIVO clients of the latest calculation in ALTO and MEDIO. A client blocked after the calculation, or left out of it, does not appear.
- A salesperson sees only their portfolio and gets 403 when sending `vendedor`. The administrator and a salesperson without a code get 403.
- An ALTO client is late from the business day after its deadline when no contact was recorded on or after the start of its run. A MEDIO client never has a deadline.
- Two simultaneous clicks on "Marcar contato" record one contact; the other gets 409 `CONTATO_JA_REGISTRADO`.
- The client profile shows the newest risk, BAIXO included, or `null`.
- `GET /painel/semana` and the list without filters give the same counts.

## Impact

- The dashboard numbers change: a client's old ALTO no longer counts when the latest calculation left that client out or the client is no longer ATIVO. The existing dashboard integration tests were updated to the new rule.
- No migration. The routes are new; `risco` changes from always `null` to the real value with the same type.
- The web screen (`add-churn-risk-screen`) and the app's Risco tab (S3T13) can call the real API.

## Validations executed

- Red (c1e587d): unit tests failed for the expected reason (7 failed, and the two new test files could not import the missing service and router); integration 22 failed (routes answered 404, profile risk null, old dashboard counts, no seed calculation).
- Green: `pnpm format:check` passed; `pnpm verify` 1345 tests passed (typecheck, lint, unit, architecture, spec, OpenAPI, skills); `pnpm test:coverage` passed; `pnpm build` passed; `pnpm test:integration` 176 passed; `openspec validate --all --strict` 23 of 23.
- Refactor: `pnpm format:check` passed; `pnpm verify` 1345 tests passed; `pnpm test:coverage` passed; `pnpm build` passed; `pnpm test:integration` 176 passed.
- Review (Red 5f5273e, then the Green commit that follows it): the seed calculation moved to midnight in Recife and six scenarios got an exact test. `pnpm format:check` passed; `pnpm verify` 1346 tests passed; `pnpm test:coverage` passed; `pnpm build` passed; `pnpm test:integration` 178 passed. The manual steps and an `EXPLAIN ANALYZE` with 100,000 risk rows are recorded in task 8.4.
- First review of PR #53 (Red 9f9af3f, Green 31e0af6): the contact became one conditional `UPDATE` and the seed stopped writing over a real calculation. `pnpm verify` 1348 tests passed; `pnpm test:integration` 180 passed.
- Merge of `develop` and second review (merge 7c27c59, then Red, Green, and Refactor): C9003 → C9005 in the seed; last purchase back to `MAX(emissao)`; a week without a row ends the ALTO run and seed rows do not count once a real calculation exists; `VERSAO_MODELO_SEED` and `addDays` in `src/shared`; Bia's router tests. `pnpm format:check` passed; `pnpm verify` 1351 tests passed; `pnpm test:coverage` passed (99.1% statements, 95.6% branches); `pnpm build` passed; `pnpm test:integration` 182 passed. Performance is recorded in task 10.5.

## Related artifacts

- Proposal: `openspec/changes/add-churn-risk-list/proposal.md`
- Specs: `openspec/changes/add-churn-risk-list/specs/`
- Design: `openspec/changes/add-churn-risk-list/design.md`
- Tasks: `openspec/changes/add-churn-risk-list/tasks.md`
- Contract pull request: #48
- ADR: not needed. The decisions (global latest calculation, 2 business days, no holidays, the list of contact outcomes) are reversible, live in one constant or one query, and are recorded in the design; the holiday question and the list of outcomes stay with DistriLux.

## Usage

- Run `pnpm db:seed` and sign in as `fernanda@distrilux.test`: `GET /clientes-em-risco` lists C9001 (ALTO) and C9005 (MEDIO). Signed in as `juliana@distrilux.test`, the list is empty and never shows C9001.
- `POST /clientes-em-risco/{riscoId}/contato` with the manager's session records the contact; a second call answers 409.

## Implementation notes

- Holidays are not counted (question open with DistriLux). Changing it touches only `addBusinessDays`.
- The seed calculation is dated the day the seed runs. S3T06 should ignore `versaoModelo = "seed"` when it checks for a calculation newer than 6 days (to be agreed with the S3T06 author).
- The salesperson-name lookup is repeated in each module (customers, orders, dashboard, risk) because modules do not import modules; moving it to `src/shared` would be a separate change.
- Archive only after `add-sales-dashboard-api` and `report-weekly-sales`.
