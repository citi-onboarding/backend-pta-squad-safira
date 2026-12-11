---
change_id: add-sales-dashboard-api
date: 2026-11-30
status: shipped
owners: [Luana Allatta Guerra]
tags: [dashboard, revenue, overdue, churn, api]
related_adrs: []
openspec_change: openspec/changes/archive/2026-12-11-add-sales-dashboard-api/
---

# Add the sales dashboard API

## Objective

Replace the weekly report the sales manager builds by hand: the revenue of the week against the previous one, by salesperson and by state, and the overdue clients (task BACK-09, US-013, US-014, US-016, RN-17). The manager's app (MOB-01) and the portal dashboard (FRONT-07) read these numbers.

## Change made

- `src/modules/dashboard` (generated with `pnpm gen:module dashboard`; router, repository, and OpenAPI written by hand):
  - `dashboard.schemas.ts` and `dashboard.openapi.ts`: the contract, published first in its own pull request (#28) so MOB-01 could start with a mock. In the review of #28 the PM removed the minimum of the money fields, because a credit note can make a sum zero or negative and the response parse would fail with 500; after that review the variation became `null` for a zero or negative previous week.
  - `dashboard.service.ts`: the week (`weekContaining`), the variation (`variacaoPercentual`), the split by salesperson and by state, the ordering, and the overdue list. The clock is injected.
  - `dashboard.repository.ts`: database queries only.
    - Revenue of the week: one `$queryRaw` that joins `Titulo` and `Cliente` and sums by the client's `codigoVendedor` and `uf`; the week's total and both lists come from those rows, so they always add up. The previous week: `titulo.aggregate`.
    - Overdue: per client with `titulo.groupBy` (`_sum` and `_min` of the due date), with the salesperson filter inside the query, for the list; for the weekly summary, one `$queryRaw` with `COUNT(DISTINCT "clienteId")` and `SUM("valorCentavos")`.
    - Churn risk: one `$queryRaw` that takes each client's latest row with `DISTINCT ON ("clienteId")` and counts the `ALTO` and `MEDIO` bands and the latest time.
    - No query takes a parameter per client except the overdue list, which loads only the overdue clients.
  - `dashboard.router.ts`: session, `requireRole("GERENTE", "FINANCEIRO")`, query validation, and response parsing.
- `src/app/create-app.ts` mounts the router at `/painel`; `scripts/generate-openapi.ts` and `scripts/check-openapi.ts` import the dashboard contract; `openapi.json` is regenerated.

## Resulting behavior

- `GET /painel/semana?data=YYYY-MM-DD` answers the Monday-to-Sunday week (America/Recife) that contains the date; without a date, or with an empty one, the current week. An impossible date or another format answers 400.
- Revenue is the sum of every receivable issued in the week, from the ERP or the spreadsheet, paid or not (RN-17). A receivable counts once, because `numero + parcela` is unique and BACK-04 rewrites a spreadsheet receivable with the ERP one.
- Revenue sums may be zero or negative, because a credit note is a receivable with a negative value; the response schemas set no minimum on money fields.
- `variacaoPercentual` is rounded to one decimal place half away from zero, and `null` when the previous week's revenue is zero or negative (dividing by a negative week would invert the sign).
- `porVendedor` and `porUf` list only salespeople and states with receivables issued in the week, largest first, and add up to the week's revenue. Revenue follows the client's current salesperson. `vendedorNome` is the name of the active `VENDEDOR` user with that code, or `null`.
- Overdue clients are clients with unpaid ERP receivables due before today in Recife, the same rule as the client profile, always relative to today. An overdue credit note counts, so an overdue amount may be zero or negative.
- `GET /painel/clientes-em-atraso?vendedor=` lists them from the largest delay to the smallest, then by the largest overdue amount, then by company name, without paging. An empty filter lists every client, and a code without overdue clients answers an empty list.
- `clientesEmRisco` counts the `ALTO` and `MEDIO` bands of each client's latest calculation; until DATA-06 it is `0`, `0`, and `null`.
- `ultimaSincronizacao.titulosEm` is the end of the last receivables sync that ended `SUCESSO` or `PARCIAL`.
- Salesperson and administrator get 403; without a session, 401.

## Impact

- API: two new read-only routes under `/painel`, documented in `openapi.json`. No existing route changes.
- Database and migrations: none. The change reads `Titulo`, `Cliente`, `Usuario`, `RiscoChurn`, and `RegistroSincronizacao`.
- Security: only the sales manager and finance see the dashboard. The query parameters hold no personal data, and the module writes no log line.
- Performance: sums and counts run in the database. The service only adds the rows by salesperson and state (one per pair). With 33,000 clients with a churn risk, `GET /painel/semana` answers normally (PostgreSQL test).
- Downstream: MOB-01 (this sprint) and FRONT-07 (Sprint 3) consume the contract.

## Validations executed

Run on 2026-11-30 on branch `feat/salesDashboardApi`:

- Red: `pnpm exec vitest run src/modules/dashboard --exclude '**/*.integration.test.ts'` → 38 failed, 3 passed (the contract tests). The service stubs threw "Not implemented", and the empty router answered 404. `pnpm test:integration src/modules/dashboard` → 14 failed, because `/painel` was not mounted.
- Green: `pnpm exec vitest run src/modules/dashboard --exclude '**/*.integration.test.ts'` → 3 files, 42 tests passed; `pnpm test:integration src/modules/dashboard` → 14 tests passed.
- `pnpm format:check`: passed.
- `pnpm verify` (typecheck, lint, tests, architecture, `openspec validate --all --strict`, `openapi:check`, skills check): passed; 53 files, 707 tests; OpenSpec 12 passed, 0 failed.
- `pnpm test:coverage`: passed (threshold on `src/shared`: 99.27% statements, 95.23% branches).
- `pnpm test:integration`: 6 files, 74 tests passed.
- `pnpm build`: passed; `dist/` holds no test file.
- `openspec validate add-sales-dashboard-api --strict`: valid.
- After the PM review of #28 (2026-12-01, branch updated with `develop`, which now has BACK-06): Red `pnpm exec vitest run src/modules/dashboard/dashboard.test.ts` → 1 failed ("expected -300 to be null"), 21 passed; Green → 3 files, 43 dashboard unit tests passed. Then `pnpm format:check` passed; `pnpm verify` passed (60 files, 813 tests; OpenSpec 13 passed, 0 failed); `pnpm test:coverage` passed (`src/shared` 99.28% statements, 95.23% branches); `pnpm test:integration` passed (8 files, 91 tests); `pnpm build` passed; `openspec validate add-sales-dashboard-api --strict` is valid.

After the PM review of #31 (2026-12-01):

- Red: `pnpm exec vitest run src/modules/dashboard --exclude '**/*.integration.test.ts'` → 8 failed, 36 passed (`this.repository.revenueByClient is not a function`); `pnpm test:integration src/modules/dashboard` → 1 failed, 14 passed ("counts the latest risk of 33,000 more clients": expected 200, got 500).
- Green: the same unit command → 3 files, 44 tests passed; `pnpm test:integration src/modules/dashboard` → 15 tests passed.
- `pnpm format:check`: passed. `pnpm verify`: passed; 60 files, 814 tests. `pnpm test:coverage`: passed; 814 tests; `src/shared` 99.28% statements, 95.23% branches (a first run timed out on the unrelated `run-diagnosis.test.ts` under load; the rerun passed). `pnpm test:integration`: 8 files, 92 tests passed. `pnpm build`: passed. `openspec validate add-sales-dashboard-api --strict`: valid.

### Check with real data (task 6.4)

On 30/11/2026 the API ran locally after `pnpm db:seed`, and its first sync against the ERP ended `SUCESSO` for the three types: 120 clients, 60 products, and 493 receivables, all from the ERP; no spreadsheet history is loaded yet. Then:

- As Fernanda (`GERENTE`), `GET /painel/semana` answered the week 2026-11-30 to 2026-12-06. Its revenue, the previous week's revenue, and the revenue by state matched plain SQL sums over `Titulo.emissao`. The variation was −74.7%, and `porVendedor` and `porUf` added up to the week's revenue.
- `?data=2026-11-23` answered −10.6% against the week before. `?data=2026-10-01` answered the first ERP week with a `null` variation, because no receivable was issued before 2026-10-01 in this database.
- The overdue count (47 clients), the overdue amount, and the largest delay (41 days) matched a plain SQL query with `origem = ERP`, `status <> PAGO`, and `vencimento` before today in Recife. The list was ordered by delay.
- `clientesEmRisco` was `0`, `0`, and `null`, and `titulosEm` was the end of that sync.
- Sérgio (`FINANCEIRO`) got 200, Patrícia (`VENDEDOR`) and Lucas (`ADMINISTRADOR`) got 403, no session got 401, and `?data=2026-02-30` got 400.

## Related artifacts

- Proposal: `openspec/changes/add-sales-dashboard-api/proposal.md`
- Specification: `openspec/changes/add-sales-dashboard-api/specs/sales-dashboard/spec.md`
- Design: `openspec/changes/add-sales-dashboard-api/design.md`
- Tasks: `openspec/changes/add-sales-dashboard-api/tasks.md`
- ADR: Not applicable. The change follows the existing module pattern.

## Usage

- Sign in as the sales manager or finance and call `GET /painel/semana` (optionally `?data=2026-11-26`) and `GET /painel/clientes-em-atraso` (optionally `?vendedor=Patrícia Lins`).
- The salesperson code is the salesperson's name as the ERP writes it (see BACK-05).

## Implementation notes

- Revenue by salesperson uses the client's current salesperson, because a receivable does not keep its salesperson; moving a client moves its past revenue.
- Until DATA-03 runs, a spreadsheet copy of an ERP receivable with a different number or installment would count twice; with the same key it counts once.
- `day` and `toDateOnly`, the day arithmetic (`addDays`), `findSalespersonNames`, and `lastCompleteReceivablesSync` repeat code of the `customers` module and `src/shared/credit`; modules do not import each other. Moving them to `src/shared` touches other members' modules, so it is a separate task, as the PM review of #31 allows.
- PM review of #31: the first version summed revenue per client and loaded the clients' salesperson and state in a second query (the lists could miss a client and the query took one parameter per client), and counted the latest risk with an `OR` per client (PostgreSQL's limit of 65,535 parameters, above about 32 thousand clients) and `Math.max(...rows)` (stack overflow with very many rows). Both were replaced by the single queries above.
- `clientesEmRisco` is ready for DATA-06; no risk is calculated yet.
