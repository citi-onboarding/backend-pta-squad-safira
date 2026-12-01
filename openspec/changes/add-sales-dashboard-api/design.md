# Design: Sales dashboard API

The decisions below follow task BACK-09, the Sprint 2 planning (contract first, review by the project manager), PRD section 4.2, US-013, US-014, US-016, RN-01, RN-13, and RN-17, and the answers of the task owner on 30/11. See `proposal.md` for the motivation and `specs/sales-dashboard/spec.md` for the observable behavior.

## Context

- DATA-01 created `Titulo` (`valorCentavos`, `emissao` and `vencimento` as dates, `status`, `origem`, unique `numero + parcela`), `Cliente` (`codigoVendedor`, `uf`), `Usuario` (`papel`, `ativo`, unique `codigoVendedor`), `RiscoChurn` (one row per client and calculation time, `faixa`), and `RegistroSincronizacao`. No migration is needed.
- BACK-04 writes ERP receivables and rewrites a spreadsheet receivable with the same `numero + parcela` as an ERP one, so a receivable exists once (RN-17). DATA-03 will discard spreadsheet receivables issued from 2026-10-01, and the ERP only has receivables from that date.
- BACK-05 put `businessDate`, `daysBetween`, and `listOverdueReceivables` in `src/shared/credit`, and reads the last complete sync and the salesperson names in its own repository. Modules must not import other modules.
- BACK-01 provides the session middleware and `requireRole` in `src/shared/http/require-role.ts`.

## Goals / Non-Goals

**Goals:**

- Sums computed in the database, so the response stays under 3 seconds with the whole history.
- The same overdue rule as the client profile, checked by a test against `listOverdueReceivables`.
- A contract that MOB-01 can mock before the implementation is finished.

**Non-Goals:**

- Caching or new indexes. `Titulo` already has indexes on `status, vencimento` and `clienteId, vencimento`; the history has a few thousand receivables.
- Any write route.

## Decisions

### Contract first, two pull requests

- Following the Sprint 2 planning, the first pull request carries only the OpenSpec change, `dashboard.schemas.ts`, `dashboard.openapi.ts`, the import in `scripts/generate-openapi.ts` and `scripts/check-openapi.ts`, the regenerated `openapi.json`, and a test that both paths and their status codes are in the document. It holds no logic.
- After it is merged into `develop`, the same branch is updated from `develop` and continues with the TDD cycle; the second pull request carries the implementation and its tests.

### Routes and contract

- `GET /painel/semana?data=` and `GET /painel/clientes-em-atraso?vendedor=`, as named in the task. JSON properties use the Portuguese names of the task.
- `data` is validated by Zod as an ISO calendar date (`YYYY-MM-DD`); an impossible date such as `2026-02-30` answers 400. `vendedor` is trimmed and up to 100 characters, because the ERP sends the salesperson's name as the code (BACK-05 risk); an empty or blank value means no filter, as an empty search does in BACK-05, so the app can send the field empty for "every salesperson".
- Weekly summary response: `semana { inicio, fim }`, `faturamentoCentavos`, `semanaAnterior { inicio, fim, faturamentoCentavos }`, `variacaoPercentual` (nullable), `porVendedor [{ codigoVendedor, vendedorNome, faturamentoCentavos }]`, `porUf [{ uf, faturamentoCentavos }]`, `clientesEmAtraso { quantidade, vencidoCentavos }`, `clientesEmRisco { alto, medio, calculadoEm }`, `ultimaSincronizacao { titulosEm }`. Dates as `YYYY-MM-DD`; times as ISO date-times.
- Overdue clients response: `{ itens: [{ cliente { id, codigoErp, razaoSocial }, vendedorNome, vencidoCentavos, maiorAtrasoDias }] }`, without paging (the task owner chose a whole list; the portal has about 120 clients). An object with `itens` leaves room for paging later without breaking the contract.
- Every response is parsed by its schema before it is sent.

### Access

- The router applies the session middleware and `requireRole("GERENTE", "FINANCEIRO")` to both routes. Salesperson and administrator get 403 (PRD 4.2: the dashboard belongs to the sales manager and finance).

### Week and variation

- The service computes the week with pure functions: the reference date is `data` or `businessDate(now)` (America/Recife), and Monday is found from the UTC weekday of that calendar date, so the server's time zone never matters. The previous week is the seven days before Monday.
- `variacaoPercentual = (week − previous) ÷ previous × 100`, rounded to one decimal place half away from zero (the task owner's choice), and `null` when the previous week is 0 or negative (PM review of #28: a credit note can make a week negative, and dividing by a negative week inverts the sign). `-0` becomes `0`. Money sums have no minimum in the response schemas for the same reason.
- Overdue clients and churn risk are always relative to today (`businessDate(now)`), whatever `data` is: they describe the situation now, not the week.
- The clock is injected into the service, so tests are deterministic.

### Revenue in the database

- Revenue of a week: `titulo.groupBy({ by: ["clienteId"] })` with `_sum.valorCentavos` for receivables whose `emissao` is between Monday and Sunday, with no filter on origin or status (RN-17). The database returns at most one row per client.
- The service then loads the `codigoVendedor` and `uf` of those clients (one query) and adds the client sums by salesperson and by state. Adding a hundred client rows in memory keeps the aggregation of thousands of receivables in the database while staying typed by Prisma.
- The previous week only needs a total: `titulo.aggregate` with `_sum.valorCentavos`.
- Alternative rejected: one `$queryRaw` SQL with a `JOIN` grouped by salesperson and state. It is a single query, but it loses Prisma's type checks, and only the PostgreSQL tests would catch a wrong column name (the task owner chose `groupBy`).
- Order: by revenue, descending, then by salesperson code or state, so the order never changes between requests. Only salespeople and states with receivables issued in the week appear, even when a credit note makes their sum zero or negative (the task owner's choice).
- Salesperson names: one query on `Usuario` for active users with the `VENDEDOR` role and those codes, as the task says. A code without such a user gives `vendedorNome: null`, following the 29/11 decision in BACK-05.

### Overdue clients in the database

- `titulo.groupBy({ by: ["clienteId"] })` with `origem = ERP`, `status ≠ PAGO`, and `vencimento < today`, returning `_sum.valorCentavos` and `_min.vencimento`. The largest delay is `daysBetween(_min.vencimento, today)`.
- The salesperson filter goes into the same query through the client relation, so it is applied in the database.
- The weekly summary uses the number of groups and the sum of their amounts; the overdue clients route also loads `codigoErp`, `razaoSocial`, and `codigoVendedor` of those clients.
- Order: largest delay, then largest overdue amount, then company name (the task owner's choice).
- An integration test runs `listOverdueReceivables` on the same receivables and checks that each client's overdue amount is the same.

### Churn risk

- For each client, only its most recent `RiscoChurn` row counts (the task owner's choice): `riscoChurn.groupBy({ by: ["clienteId"] })` with `_max.calculadoEm`, then one query counting the rows that match those client and time pairs, by `faixa`. `calculadoEm` in the response is the most recent of those times.
- While the table is empty (until DATA-06), the counts are 0 and `calculadoEm` is `null`.
- Alternative rejected: Prisma's `distinct`, which reads every row and removes duplicates in memory.

### Receivables freshness

- `ultimaSincronizacao.titulosEm` is the latest `terminouEm` of `SINCRONIZACAO_TITULOS` with `resultado` `SUCESSO` or `PARCIAL`, the same "complete run" as the client profile (the task owner's choice).

### Code organization

- `pnpm gen:module dashboard` creates the module; the router, repository, and OpenAPI files are written by hand, following the `customers` module.
- `dashboard.repository.ts` holds only Prisma queries; `dashboard.service.ts` holds the week, the variation, the roll-up, and the ordering; `dashboard.router.ts` holds only HTTP.
- `src/app/create-app.ts` registers the router at `/painel`.

## Risks / Trade-offs

- [Revenue by salesperson uses the client's current salesperson] → A receivable does not keep its salesperson, so a client moved to another salesperson moves its past revenue too. Stated in the task; acceptable for the weekly report.
- [The salesperson code is the salesperson's name] → As in BACK-05, a portal salesperson whose code does not match the ERP name exactly gives `vendedorNome: null`; the revenue still appears under the code.
- [Spreadsheet receivables issued from 2026-10-01 before DATA-03] → A receivable is stored once per `numero + parcela`, and BACK-04 rewrites a spreadsheet receivable with the ERP one that has the same key, so the same receivable never counts twice. The only way to count a sale twice is a spreadsheet copy with a different number or installment than the ERP; DATA-03 removes that case by discarding spreadsheet receivables issued from 2026-10-01. The test of a week that crosses 01/10/2026 covers the same-key case.
- [Days overdue at midnight] → "Today" is the Recife date, the same as the client profile, so both screens change day at the same time.

## Migration Plan

No migration. Deploy with the API; rollback is reverting the change. The routes only read existing tables.
