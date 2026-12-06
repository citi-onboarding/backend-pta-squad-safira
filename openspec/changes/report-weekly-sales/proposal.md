## Why

At the follow-up meeting of 2026-12-02 (question 16), Fernanda, the sales manager, answered that "sales" on the dashboard means the value of the orders placed, not the revenue billed. The weekly summary of the sales dashboard (BACK-09) and the manager app (MOB-01) were built on revenue, the sum of the receivables issued in the week (RN-17). The project manager decided on 2026-12-06 to follow the client: the weekly figures become sales.

## What Changes

- **BREAKING** `GET /painel/semana` reports the value of the orders placed in the week instead of the receivables issued: `faturamentoCentavos` becomes `vendasCentavos` in the summary, in `semanaAnterior`, in each `porVendedor` entry, and in each `porUf` entry. The variation, the overdue clients, the churn-risk counts, and the sync time do not change.
- An order, identified by its number, counts once, on one day, from the best source the portal has for it:
  1. an order of the spreadsheet history (`PedidoHistorico`), on its date, with the sum of its lines that were not cancelled;
  2. an order the portal sent to the ERP, on the day (America/Recife) it reached `ENVIADO_AO_ERP`, with its total;
  3. an order the portal only knows from its ERP receivables (placed directly in the ERP), on the earliest issue date of its receivables, with their sum; spreadsheet receivables never count.
     A source never counts an order number that a source before it in this list already counted.
- The split by salesperson and by state keeps using the client as it is now.
- `GET /painel/clientes-em-atraso` does not change.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `sales-dashboard`: the requirements "Weekly revenue" and "Revenue by salesperson and by state" become "Weekly sales" and "Sales by salesperson and by state". The capability comes from the active change `add-sales-dashboard-api`, which must be archived before this one.

## Impact

- Business: the dashboard and the app show what the sales manager calls sales, the value of the orders placed, as she answered on 2026-12-02. Orders placed directly in the ERP before the portal are known only when billed, so they count on the date of their first receivable.
- API: breaking rename in the `WeeklySummary`, `SalespersonRevenue`, and `StateRevenue` components of `openapi.json` (the components become `SalespersonSales` and `StateSales`). The manager app (MOB-01) is the only client in use; it changes in the mobile repository (branch `feat/weeklySales`, change `show-weekly-sales`), whose pull request must merge before or together with this one and be deployed with it. The web dashboard (FRONT-07) is not built yet.
- Database: no migration. The summary reads `PedidoHistorico`, `Pedido`, `HistoricoStatus`, `Titulo`, and `Cliente`.
- Security: no change; the route keeps the sales manager and finance roles.
- Observability: no new log lines.
- Documentation: ADR on the definition of sales, change summary in `docs/changes/report-weekly-sales.md`, and the PRD reading recorded in the ADR (US-013 says revenue; the client's answer prevails).

## In scope

- The weekly summary's sales, its split, the regenerated `openapi.json`, and tests.

## Out of scope

- The monthly evolution (US-015, E05 in the squad's planning) and sales by product category.
- Storing ERP orders in the portal: the test ERP lists only the orders the portal created, and an order number from a receivable answers 404, so reading ERP orders would not add sales today.
- Questions without an answer from DistriLux (2, 3, 5): nothing is implemented for them.
