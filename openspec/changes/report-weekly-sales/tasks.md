# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the `sales-dashboard` delta (weekly sales and the split, renamed from revenue), and the design, after question 16 and the project manager's decision of 2026-12-06.
- [x] 1.2 Run `openspec validate report-weekly-sales --strict`. 2026-12-06: valid.

## 2. Red

- [x] 2.1 Unit tests in `dashboard.test.ts` with the in-memory repository: sales total, previous week, variation, and both lists from the sales rows, with the `vendasCentavos` field names.
- [x] 2.2 Contract tests in `dashboard.openapi.test.ts`: `vendasCentavos` in `WeeklySummary`, `SalespersonSales`, and `StateSales`, and no `faturamentoCentavos`.
- [x] 2.3 PostgreSQL integration tests in `dashboard.integration.test.ts` for every scenario of "Weekly sales" and "Sales by salesperson and by state".
- [x] 2.4 Run the tests and confirm that they fail for the expected reason. 2026-12-06: `dashboard.test.ts` and `dashboard.openapi.test.ts` 10 failed, 16 passed (the service still calls `revenueByPlacement`; the contract still publishes `faturamentoCentavos`, `SalespersonRevenue`, and `StateRevenue`); `dashboard.integration.test.ts` 5 failed, 12 passed (the weekly summary still sums receivables under `faturamentoCentavos`). The overdue, risk, and access tests stay green.

## 3. Green

- [x] 3.1 Rename the schemas, the service, and the repository interface to sales (`salesByPlacement`, `salesTotal`, `SalespersonSales`, `StateSales`, `vendasCentavos`); the route test fixture follows.
- [x] 3.2 Write the sales statement in `dashboard.repository.ts` from the three sources, each order once by client and number (`ordersPlaced`, one `WITH` shared by the split and the total).
- [x] 3.3 Regenerate `openapi.json` and run the tests until they pass. 2026-12-06: `src/modules/dashboard` 62 passed; `dashboard.integration.test.ts` 17 passed.

## 4. Refactor and consolidation

- [x] 4.1 Refactor names and comments (descriptions in the schemas and the route say sales, question 16); run the tests again.
- [x] 4.2 Write ADR-0008 and `docs/changes/report-weekly-sales.md`, and add both to their indexes.
- [x] 4.3 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`, and record the results. 2026-12-06: `format:check` passed for every versioned file; `verify` passed (1166 unit tests, architecture 3, OpenSpec 21/21, OpenAPI and skills checks); `test:coverage` 1166 passed; `test:integration` 143 passed (Docker, PostgreSQL 17); `build` passed.
- [x] 4.4 Review before commit (`citi-review-change`, 0 critical): rollout states that the mobile pull request merges before or with this one; test names and the scenario "Spreadsheet order billed in a later week" match the tests; the change summary records the validations; the design notes a portal order in send error billed anyway.
