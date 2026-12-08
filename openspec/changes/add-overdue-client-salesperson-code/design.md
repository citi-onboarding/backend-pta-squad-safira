## Context

See proposal.md - Why. `DashboardService.overdueClients` already reads each client's `codigoVendedor` (`OverdueClientRecord`) to look up `vendedorNome`; it only does not return it.

## Goals / Non-Goals

**Goals:** each overdue client names its salesperson code, the value the `vendedor` filter accepts.

**Non-Goals:** a salesperson list route; changes to the weekly summary or to the filter rule.

## Decisions

- **Add `codigoVendedor` next to `vendedorNome`**, at the item level and not inside `cliente`, with the same name and description as `SalespersonSales.codigoVendedor`. The screen reads the code and the name the same way in both routes. Rejected: putting it inside `cliente` (the weekly summary keeps it at the item level), or replacing `vendedorNome` (the name of the portal user is still what the screen shows when there is one).
- **Required, not nullable**: `Cliente.codigoVendedor` is a required column, so every overdue client has one.
- **Contract and implementation in one pull request**: the field is one line of schema and one of mapping; the FRONT-07 card asks for a single small pull request.

## Risks / Trade-offs

- [A strict client of the old contract rejects the new field] → Only the web dashboard reads this route, and it is not built yet; the manager app reads only the weekly summary.

## Migration Plan

Deploy as usual; no migration. Rollback removes the field, which no released client depends on.
