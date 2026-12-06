## Context

`GET /painel/semana` (BACK-09) sums the receivables issued in the week (RN-17) and splits the sum by the client's salesperson and state in one SQL statement (`revenueByPlacement`), so the total and both lists always add up. The manager app (MOB-01) reads the same summary. The sales manager answered on 2026-12-02 that "sales" is the value of the orders placed (question 16), and the project manager decided on 2026-12-06 to follow her.

The portal knows orders from three places, none of them complete on its own:

- `PedidoHistorico`: one row per line of the spreadsheet orders (2025 to the cutover), with `numero`, `data`, `quantidade`, `precoUnitarioCentavos`, and `cancelado`. Lines without a safe match are in the load report, not here.
- `Pedido`: orders built in the portal. One that reached the ERP has `numeroErp` and a `HistoricoStatus` row whose `para` is `ENVIADO_AO_ERP`.
- `Titulo`: receivables, each with the ERP order number in `pedidoErp`, from both origins.

The ERP lists orders (`GET /v1/pedidos`), but on 2026-12-06 the test ERP listed only the 5 orders the portal created, and the receivables' order numbers answer 404 on `GET /v1/pedidos/{numero}` (DATA-04). Orders placed directly in the ERP before the portal are therefore known only from their receivables.

## Goals / Non-Goals

**Goals:**

- Weekly sales in the summary, the previous week, and the split by salesperson and state, each order counted once.
- No migration and no change to the ERP synchronization.

**Non-Goals:**

- The monthly evolution and sales by product category (E05 in the squad's planning).
- Reading or storing ERP orders.
- Keeping revenue next to sales: the client asked for sales, and the project manager chose to follow her (option 1 of the analysis of 2026-12-06).

## Decisions

1. **One order, one source, one day.** An order is identified by its client and its number, as the churn dataset does (DATA-05: "the customer-order pair identifies one purchase"). The sources are taken in a fixed order and a later source skips any client and number an earlier one counted:
   1. spreadsheet orders, by `PedidoHistorico.numero`, on `data`, summing `quantidade × precoUnitarioCentavos` of the lines with `cancelado = false`;
   2. portal orders with `numeroErp`, on the America/Recife date of their latest `ENVIADO_AO_ERP` history entry, with `totalCentavos`, unless that client and number are a spreadsheet order;
   3. receivables grouped by client and `pedidoErp`, on the earliest `emissao`, with the sum of `valorCentavos`, unless that client and number are a spreadsheet order or a portal order.
   - _Why this order:_ the spreadsheet has the real order date and lines; the portal has the real send moment and total; receivables only give the billing date, so they are the fallback.
   - _Rejected: a date cutover as in RN-17 (spreadsheet before 2026-10-01, ERP after)._ A spreadsheet order billed in October would count twice (from the spreadsheet in September and from its receivable in October) or not at all, depending on which side the cutover drops. Skipping by number counts it once.
   - _Rejected: storing ERP orders (`PedidoErp`)._ The test ERP does not expose the orders behind the receivables, so the table would hold only the portal's orders, which `Pedido` already has.
2. **Same shape, one statement.** The repository keeps one SQL statement that returns the week's sales by the client's salesperson and state (`salesByPlacement`), built from the three sources as subqueries joined to `Cliente`. The service still derives the total and both lists from those rows, so they add up, and reuses the same statement for the previous week's total.
3. **Recife day for portal orders.** `HistoricoStatus.em` is a timestamp; the statement converts it with `AT TIME ZONE 'America/Recife'` before comparing with the week's dates, as the dashboard's week already uses the Recife business date.
4. **Latest send entry.** An order goes to `ENVIADO_AO_ERP` once; if a corrective entry ever repeats it, the latest one decides the day, so the order still counts once.
5. **Breaking rename, delivered with the app.** `faturamentoCentavos` becomes `vendasCentavos` in the summary, `semanaAnterior`, `porVendedor`, and `porUf`, and the OpenAPI components `SalespersonRevenue` and `StateRevenue` become `SalespersonSales` and `StateSales`. Keeping the old name with a new meaning would mislead every future reader. The only client in use is the manager app (MOB-01), changed in the mobile repository (branch `feat/weeklySales`, change `show-weekly-sales`); the web dashboard (FRONT-07) is not built.
6. **ADR.** The definition of sales crosses the dashboard, the app, and the monthly evolution, and departs from the PRD's wording (US-013 says revenue), so it is recorded in an ADR.

## Risks / Trade-offs

- **[Orders placed directly in the ERP]** Before the portal is in use, they count on their first receivable's issue date, which is the billing date, not the order date. After go-live every order passes through the portal. → Recorded in the ADR and the change summary.
- **[Spreadsheet pending lines]** An order with some lines in the load report's pending list counts only its loaded lines. → Same limitation as the history itself (US-011); visible in the load report.
- **[Shared numbering]** The spreadsheet orders and the ERP receivables use one numbering (the receivables synced on 2026-12-06 point to orders 43700 to 44057, the same sequence as the spreadsheet), so the same number is the same order; that is what makes skipping by number correct. Portal orders get the number the ERP returns. → An integration test fixes the skip rule.
- **[Breaking contract]** An app build that is not updated would fail to parse the summary. → The mobile pull request merges before or together with this one, and both are deployed together; the app is not in the stores yet.
- **[Portal order in send error billed anyway]** If the ERP created and billed an order whose send ended in `ERRO_DE_ENVIO` (no `numeroErp` in the portal), its receivables count it through source 3. That is the order placed in the ERP, so counting it once is right; the portal order itself never counts.

## Migration Plan

No database migration. Merge the mobile pull request (`show-weekly-sales`) before or with this one and deploy both together. Rollback: revert both.
