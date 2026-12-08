---
change_id: add-overdue-client-salesperson-code
date: 2026-12-08
status: in-progress
owners: [Gabriel Freitas de Albuquerque]
tags: [dashboard, overdue-clients]
related_adrs: []
openspec_change: openspec/changes/add-overdue-client-salesperson-code/
---

# Salesperson code of each overdue client

## Objective

Let the portal dashboard (FRONT-07) filter the overdue clients by salesperson: each item now names its salesperson as the ERP writes it, the value the `vendedor` filter takes.

## Change made

`overdueClientSchema` in `dashboard.schemas.ts` gains a required `codigoVendedor` next to `vendedorNome`, and `DashboardService.overdueClients` returns the client's `codigoVendedor`, which it already read to look up the name. `SalespersonSales.codigoVendedor` and the new field share one schema, so both carry the same description. `openapi.json` was regenerated.

## Resulting behavior

- Every item of `GET /painel/clientes-em-atraso` carries `codigoVendedor`, for example `"Patrícia Lins"`.
- `vendedorNome` keeps its meaning: the active portal salesperson with that code, or `null`; the code is there even when the name is `null`.
- Asking the route again with `vendedor` set to an item's `codigoVendedor` lists only that salesperson's clients.

## Impact

Additive contract change in `OverdueClient`. The web dashboard (FRONT-07) is its first reader; the manager app (MOB-01) reads only `GET /painel/semana`. No database, permission, or weekly summary change.

## Validations executed

2026-12-08, Node 22.23:

- Red: 7 unit tests (`dashboard.test.ts`, `dashboard.router.test.ts`, `dashboard.openapi.test.ts`) and 2 PostgreSQL tests (`dashboard.integration.test.ts`) failed for the missing field. Green: 67 unit and 19 PostgreSQL dashboard tests passed.
- `pnpm format:check`: passed.
- `pnpm verify` (typecheck, lint, unit tests, architecture, `openspec validate --all --strict`, OpenAPI and skills checks): passed; 1294 tests, OpenSpec 25/25.
- `pnpm test:coverage`: 1294 passed, 99.07% statements, 95.5% branches.
- `pnpm build`: passed.
- `pnpm test:integration`: 156 passed.
- `openspec validate add-overdue-client-salesperson-code --strict`: valid.

## Related artifacts

- Proposal: `openspec/changes/add-overdue-client-salesperson-code/proposal.md`
- Specification: `openspec/changes/add-overdue-client-salesperson-code/specs/sales-dashboard/spec.md`
- Design: `openspec/changes/add-overdue-client-salesperson-code/design.md`
- Tasks: `openspec/changes/add-overdue-client-salesperson-code/tasks.md`
- ADR: Not applicable (one additive field, no architectural decision).

## Usage

`GET /painel/clientes-em-atraso` as the sales manager or finance; build the salesperson filter from `itens[].codigoVendedor`, show `vendedorNome` when it is not `null`, and send the chosen code, URL-encoded, as `?vendedor=`.

## Implementation notes

The requirement it modifies, "Overdue clients", is still in the unarchived `add-sales-dashboard-api` change; archive that change before this one.
