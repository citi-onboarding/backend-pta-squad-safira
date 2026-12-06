---
change_id: report-weekly-sales
date: 2026-12-06
status: in-progress
owners: [Safira Moraes]
tags: [dashboard, sales, breaking]
related_adrs: [ADR-0008]
openspec_change: openspec/changes/report-weekly-sales/
---

# Weekly sales are the orders placed

## Objective

Show on the dashboard and in the manager app the value of the orders placed in the week, which is what the sales manager calls sales (question 16, 2026-12-02), instead of the receivables issued.

## Change made

- `GET /painel/semana` sums the orders placed in the week. Each order, identified by its number, counts once, for the client of the first source that knows it: the spreadsheet history (lines not cancelled, on the order date), the portal (orders that reached the ERP, on the America/Recife day of `ENVIADO_AO_ERP`, with their total), or its ERP receivables (orders placed directly in the ERP, on the earliest issue date, with their sum). Spreadsheet receivables never count.
- One SQL statement in `dashboard.repository.ts` builds the orders from the three sources once and sums the week and the previous week by the client's current salesperson and state, so the total and both lists still add up and the previous week comes from the same snapshot.
- **Breaking:** `faturamentoCentavos` became `vendasCentavos` in the summary, `semanaAnterior`, `porVendedor`, and `porUf`; the OpenAPI components `SalespersonRevenue` and `StateRevenue` became `SalespersonSales` and `StateSales`.

## Resulting behavior

- A spreadsheet order counts the lines that are not cancelled; an order with every line cancelled counts nothing.
- A portal order counts on the day it reached the ERP in Recife: one sent at 23:30 on a Sunday counts in that week, not in the next one.
- The receivables of an order already counted from the spreadsheet or the portal add nothing, even under another client code; neither does a spreadsheet receivable.
- A credit note reduces only an order known only from its receivables.
- An order placed directly in the ERP counts on the issue date of its first receivable, with all its installments.
- Drafts, orders blocked by credit, and orders in send error do not count.
- Overdue clients, churn-risk counts, and the receivables sync time are unchanged.

## Impact

- Manager app (MOB-01): reads `vendasCentavos` and says "Vendas" in the mobile repository (branch `feat/weeklySales`, change `show-weekly-sales`); its pull request merges before or with this one, and both deploy together.
- Web dashboard (FRONT-07): not built yet; it uses the new names.
- Monthly evolution (E05 in the squad's planning, outside this repository): follows the same definition.
- No migration, no ERP call, no new log lines.

## Validations executed

Run on 2026-12-06 (Node 22):

- `openspec validate report-weekly-sales --strict`: valid.
- `pnpm format:check`: passed for every versioned file.
- `pnpm verify` (typecheck, lint, unit tests, architecture, `openspec validate --all --strict`, OpenAPI and skills checks): passed; 1166 unit tests, architecture 3, OpenSpec 21/21.
- `pnpm test:coverage`: 1166 passed.
- `pnpm test:integration` (Docker, PostgreSQL 17): 144 passed, 18 of them in `dashboard.integration.test.ts` (after the review fixes of 2026-12-06).
- `pnpm build`: passed.

## Related artifacts

- Proposal: `openspec/changes/report-weekly-sales/proposal.md`
- Specification: `openspec/changes/report-weekly-sales/specs/sales-dashboard/spec.md`
- Design: `openspec/changes/report-weekly-sales/design.md`
- Tasks: `openspec/changes/report-weekly-sales/tasks.md`
- ADR: `docs/adr/0008-dashboard-sales-are-orders-placed.md`

## Usage

`GET /painel/semana?data=AAAA-MM-DD` as the sales manager or finance; read `vendasCentavos`, `semanaAnterior.vendasCentavos`, `porVendedor[].vendasCentavos`, and `porUf[].vendasCentavos`.

## Implementation notes

- Archive `add-sales-dashboard-api` before this change: this one renames and modifies two of its requirements.
- Orders placed directly in the ERP count on their billing date (ADR-0008). After the portal is in use, every order passes through it.
- Orders are matched by number, not by client and number, after the code review of 2026-12-06: the spreadsheet picks the client by code or by name, and the ERP may bill under another code.
- The test ERP lists only the portal's own orders (`GET /v1/pedidos`, 2026-12-06), so the portal does not store ERP orders yet.
