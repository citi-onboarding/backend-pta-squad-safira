## 1. SDD

- [x] 1.1 Write the proposal, the design, and the `sales-dashboard` delta spec (MODIFIED "Overdue clients").
- [x] 1.2 Run `openspec validate add-overdue-client-salesperson-code --strict`.

## 2. Red

- [x] 2.1 The developer writes the tests: `dashboard.test.ts` (each item carries `codigoVendedor`, also without a portal user), `dashboard.router.test.ts` (the response schema requires `codigoVendedor`), `dashboard.openapi.test.ts` (`OverdueClient` lists it as required), and `dashboard.integration.test.ts` (PostgreSQL: the code of an item filters the list). Run them and confirm they fail for the missing field (7 unit and 2 PostgreSQL tests failed, 2026-12-08).

## 3. Green

- [x] 3.1 Add `codigoVendedor` to `overdueClientSchema` in `dashboard.schemas.ts` and return it from `DashboardService.overdueClients`; regenerate `openapi.json` with `pnpm openapi:generate`; rerun the tests until they pass (67 unit and 19 PostgreSQL dashboard tests passed, 2026-12-08).

## 4. Refactor

- [x] 4.1 Review names and descriptions against `SalespersonSales`, keeping the behavior; rerun the dashboard tests (no further change: both fields already share one schema).

## 5. Consolidation

- [x] 5.1 Write `docs/changes/add-overdue-client-salesperson-code.md` from `docs/templates/change.md`, update `docs/changes/README.md`, and evaluate whether an ADR is needed.
- [x] 5.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`, and record the results with the date (2026-12-08, all passed; see the change summary).
