# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the sales-dashboard spec, and the design, with the task owner's answers of 30/11 (complete receivables sync, variation with one decimal place, latest risk per client, contract first on the same branch, only salespeople and states with revenue, overdue order by delay, amount, and name without paging, and Prisma `groupBy`).
- [x] 1.2 Run `openspec validate add-sales-dashboard-api --strict`.

## 2. Contract (first pull request)

- [x] 2.1 Generate the module with `pnpm gen:module dashboard`; the empty service and the `it.todo` test it creates are left out until the Red phase, because lint rejects an empty class.
- [x] 2.2 Write the request and response schemas in `dashboard.schemas.ts`: week query, overdue clients query, weekly summary, revenue by salesperson and by state, overdue and risk counts, receivables freshness, and overdue client item.
- [x] 2.3 Register `GET /painel/semana` and `GET /painel/clientes-em-atraso` in `dashboard.openapi.ts`, with the 200, 400, 401, and 403 responses, and import it in `scripts/generate-openapi.ts` and `scripts/check-openapi.ts`.
- [x] 2.4 Developer writes a test that the OpenAPI document contains both paths and their responses, and runs it.
- [x] 2.5 Regenerate `openapi.json` with `pnpm openapi:generate`, run the gates, and open the contract pull request to `develop` so MOB-01 can use it.

## 3. Red

- [x] 3.1 Developer writes unit tests for the week (middle of the week, Sunday, Monday, no date late on Sunday in Recife) and the variation (growth, fall with a long fraction, half away from zero, previous week 0).
- [x] 3.2 Developer writes unit tests for the service with an in-memory repository: revenue roll-up by salesperson and by state, order and ties, lists that add up to the total, salesperson name or `null`, overdue counts and the overdue list with its order and filter, risk counts, and receivables freshness.
- [x] 3.3 Developer writes router tests: 401 without a session, 403 for the salesperson and the administrator, 400 for an invalid date and an invalid salesperson code, and responses that match the schemas.
- [x] 3.4 Developer writes PostgreSQL integration tests with their own clients, users, receivables, risks, and sync records: a week that crosses 01/10/2026 (spreadsheet before, ERP after, a receivable rewritten by the ERP counted once), paid and unpaid receivables in the revenue, previous week without revenue, revenue by salesperson and by state, overdue by due date compared with `listOverdueReceivables`, latest risk per client, complete receivables sync, and 403 for the salesperson.
- [x] 3.5 Run the tests and confirm that they fail for the expected reason.

## 4. Green

- [x] 4.1 Implement `dashboard.repository.ts`: revenue per client in a week, revenue total, client salesperson and state, active salesperson names, overdue groups per client with the salesperson filter, latest risk per client, and the last complete receivables sync.
- [x] 4.2 Implement `dashboard.service.ts` with the clock injected: week, variation, roll-up, ordering, and the overdue list.
- [x] 4.3 Implement `dashboard.router.ts` with the session middleware, `requireRole("GERENTE", "FINANCEIRO")`, request validation, and response parsing.
- [x] 4.4 Register the router at `/painel` in `src/app/create-app.ts`.
- [x] 4.5 Run the tests until they pass.

## 5. Refactor

- [x] 5.1 Review names, duplication, and logs.
- [x] 5.2 Run the tests again after refactoring.

## 6. Consolidation

- [x] 6.1 Write `docs/changes/add-sales-dashboard-api.md` using `docs/templates/change.md` and evaluate whether an ADR is needed (none: the module follows the existing pattern). The row in `docs/changes/README.md` is added after the merge, as that index asks.
- [x] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`.
- [x] 6.3 Run `openspec validate add-sales-dashboard-api --strict`.
- [x] 6.4 With the seed and a sync against the ERP, call `/painel/semana` as Fernanda and check the numbers against the ERP receivables in the database; check that Patrícia gets 403.
- [ ] 6.5 Write the handoff message for MOB-01 (and FRONT-07), and open the implementation pull request to `develop`.

## 7. PM review of the contract (#28)

- [x] 7.1 Update the spec and the design: a revenue sum may be zero or negative (credit notes), and the variation is `null` when the previous week is zero or negative.
- [x] 7.2 Red: developer writes unit tests for a negative previous week and runs them to see them fail.
- [x] 7.3 Green: return `null` when the previous week is zero or negative, and update the schema description and `openapi.json`.
- [x] 7.4 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, `pnpm build`, and `openspec validate add-sales-dashboard-api --strict` again.

## 8. PM review of the implementation (#31)

- [x] 8.1 Update the design: revenue by salesperson and state in one query that always adds up to the total, the latest churn risk with `DISTINCT ON` and no parameter per client, and the overdue summary counted in the database; the shared helpers are a separate task.
- [x] 8.2 Red: developer writes a PostgreSQL test with 33,000 clients with a churn risk, unit tests for the summary built from salesperson and state rows and from the overdue summary, and runs them to see them fail.
- [x] 8.3 Green: implement the three queries and remove the per-client placement and the duplicated trim.
- [ ] 8.4 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, `pnpm build`, and `openspec validate add-sales-dashboard-api --strict` again, and update the change summary.
