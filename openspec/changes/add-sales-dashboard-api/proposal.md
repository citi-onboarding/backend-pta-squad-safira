## Why

Every Monday the sales manager builds the weekly sales report by hand: revenue of the week against the previous one, split by salesperson and by state, and the clients with overdue receivables (US-013, US-014, US-016). The manager's app (MOB-01, this sprint) and the portal dashboard (FRONT-07, Sprint 3) both need these numbers from the server, so they are blocked until the API exists.

## What Changes

- Add `GET /painel/semana?data=YYYY-MM-DD`, the weekly summary for the Monday-to-Sunday week that contains the date, in America/Recife (the current week when `data` is missing):
  - the revenue of the week and of the previous week, with the variation in percent rounded to one decimal place, or `null` when the previous week had no revenue;
  - the revenue of the week by salesperson and by state (UF), listing only salespeople and states with revenue, from the largest to the smallest;
  - the number of clients with overdue receivables and the overdue amount;
  - the number of clients in the high and medium churn-risk bands, ready for DATA-06 to fill in;
  - the time of the last complete receivables sync.
- Revenue follows RN-17: the sum of the receivables (`Titulo.valorCentavos`) issued in the period, whatever their origin, so the spreadsheet history and the ERP form one series without counting a receivable twice.
- Add `GET /painel/clientes-em-atraso?vendedor=`, the list of clients with overdue receivables, each with its salesperson name, overdue amount, and largest delay in days, from the largest delay to the smallest, optionally filtered by salesperson code.
- Overdue receivables follow the same rule as the client profile (BACK-05): unpaid ERP receivables due before today in America/Recife.
- Only the sales manager and the finance role see the dashboard (PRD 4.2). The salesperson and the administrator get 403.
- Publish both routes in `openapi.json` first, in a pull request with the contract only, so MOB-01 can start with a mock.

## Capabilities

### New Capabilities

- `sales-dashboard`: the weekly sales numbers of the sales manager (revenue by week, salesperson, and state; overdue clients; churn-risk counts) and the list of overdue clients.

### Modified Capabilities

None.

## Impact

- Business: the numbers replace the manual Monday report (RN-17), for the manager's app and the portal dashboard.
- API: two new read-only routes under `/painel`, documented in `openapi.json`. No existing route changes.
- Database: no migration. The change reads the existing `Titulo`, `Cliente`, `Usuario`, `RiscoChurn`, and `RegistroSincronizacao` tables. Sums are computed in the database, so the response stays under 3 seconds with the full history.
- Security: every route requires a session (BACK-01) and the `GERENTE` or `FINANCEIRO` role. The query parameters (a date and a salesperson code) hold no personal data.
- Observability: no new log lines.
- Documentation: change summary in `docs/changes/`. No ADR expected, because the change follows the existing module pattern and adds no cross-cutting decision.

## In scope

- The `dashboard` module (schemas, OpenAPI, repository, service, router, tests) and its registration in the application under `/painel`.
- Unit tests for the week, the variation, and RN-17; route tests for access and validation; integration tests with PostgreSQL, including a week that crosses 01/10/2026.

## Non-goals

- The monthly evolution chart (FRONT-15).
- Contracts and notices (BACK-11 and BACK-12).
- The list of clients at churn risk (FRONT-10) and the churn model itself (DATA-06).
- Cleaning the spreadsheet history (DATA-03): this change sums whatever receivables are in the database.
- A different meaning of "sales": if the client decides that sales are not revenue, it becomes a new change.
- The dashboard screens (MOB-01 and FRONT-07).
