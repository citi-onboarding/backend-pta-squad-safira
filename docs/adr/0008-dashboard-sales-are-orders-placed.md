---
title: ADR-0008
status: proposed
date: 2026-12-06
owners: [Safira Moraes]
tags: [dashboard, sales, orders, mobile]
supersedes: null
superseded_by: null
---

# 0008: Dashboard sales are the orders placed, each counted once from its best source

## Context

The PRD describes the weekly figure of the sales dashboard as revenue, the sum of the receivables issued in the period (US-013, RN-17), and BACK-09 and the manager app (MOB-01) were built that way. At the follow-up meeting of 2026-12-02 the team asked whether "sales" on the dashboard should be the revenue or the value of the orders placed (question 16), and Fernanda, the sales manager, answered "the value of the orders". On 2026-12-06 the project manager decided to follow the client.

The portal knows orders from three places, none complete on its own: the spreadsheet history (`PedidoHistorico`, 2025 to the cutover), the orders built in the portal (`Pedido`, with `numeroErp` once they reach the ERP), and the receivables (`Titulo.pedidoErp`). The ERP lists orders (`GET /v1/pedidos`), but on 2026-12-06 the test ERP listed only the 5 orders the portal created, and the orders behind the receivables answer 404 by number (DATA-04). The spreadsheet and the ERP share one order numbering: the receivables synced on 2026-12-06 point to orders 43700 to 44057.

## Decision

- "Sales" on the dashboard and in the app are the value of the orders placed. The revenue figure is not shown next to them.
- An order is its number: the spreadsheet and the ERP share one numbering, and the ERP number identifies the order in the whole ERP (as in ADR-0005). It counts once, on one day, for the client of the first source that knows it:
  1. a spreadsheet order, on its date, with the lines that are not cancelled;
  2. a portal order that reached the ERP, on the America/Recife day of its `ENVIADO_AO_ERP` history entry, with its total;
  3. an order known only from its ERP receivables, on their earliest issue date, with their sum.
- Spreadsheet receivables never count: the spreadsheet orders cover their period, and their order numbers are not guaranteed to follow the ERP numbering.
- A credit note reduces only an order known only from its receivables.
- A portal order that has not reached the ERP is not a sale.
- The API names the figure `vendasCentavos`; the old `faturamentoCentavos` name is removed, not reused.
- Future figures of sales (the monthly evolution, E05) follow the same definition.

## Consequences

### Positive

- The dashboard and the app show the number the sales manager uses.
- No migration and no new ERP calls: the three sources are already in the database.
- Skipping by number counts a spreadsheet order billed after the cutover, and a portal order with receivables, once, even when the ERP bills it under another client code.

### Negative

- Orders placed directly in the ERP before the portal is in use are known only from their receivables, so they count on the billing date, not the order date.
- A spreadsheet order with lines in the load's pending list counts only its loaded lines; one with every line pending does not count.
- A portal order cancelled in the ERP after it was sent keeps counting; no source corrects it.
- An order known only from its receivables takes the value of every installment, so a later installment changes a week already shown.
- A credit note on an order counted from the spreadsheet or the portal does not reduce sales.
- Breaking rename of the weekly summary: the manager app must be released with the backend.
- The PRD's wording (US-013, US-015) says revenue; this ADR records why the dashboard departs from it.

## Alternatives considered

### Keep revenue (RN-17)

What the PRD says, and what was built. Rejected because the client answered the question explicitly.

### Show sales and revenue side by side

Keeps the PRD's figure and adds the client's. Rejected by the project manager: the client asked for sales, and two similar figures would confuse the reader.

### A date cutover, as RN-17 does for receivables

Spreadsheet orders before 2026-10-01 and ERP data after. A spreadsheet order billed in October would count twice or not at all, depending on the side the cutover drops. Skipping by number counts it once.

### Match orders by client and number

What the churn dataset does (DATA-05). Rejected after the code review of 2026-12-06: the spreadsheet picks the client by code or by name and the ERP may bill under another code, so the same order would count twice.

### Store ERP orders in the portal (`PedidoErp`)

Read `GET /v1/pedidos` and keep each order's date, total, and items. Rejected for now: the test ERP lists only the portal's own orders, which `Pedido` already has. Revisit if the production ERP lists the orders placed outside the portal, or when the monthly evolution needs items by category (E05).

## References

- Answers of DistriLux, question 16 (follow-up meeting of 2026-12-02), in the squad's document `Perguntas_Respondidas_DistriLux.md`, kept outside this repository.
- `openspec/changes/report-weekly-sales/`.
- `docs/changes/report-weekly-sales.md`.
