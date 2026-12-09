## Why

The portal dashboard (FRONT-07) filters the overdue clients by salesperson, and the filter (`vendedor`) expects the salesperson's name as the ERP writes it ("Patrícia Lins"). Each overdue client carries only `vendedorNome`, the name of the active portal user with that code, which is `null` when the salesperson has no portal user and may differ from the ERP name. The screen cannot build the filter or name the salesperson of such a client.

## What Changes

- Each item of `GET /painel/clientes-em-atraso` also carries `codigoVendedor`, the client's salesperson as the ERP writes it (`Cliente.codigoVendedor`), the same value the `vendedor` filter accepts.
- `vendedorNome` keeps its meaning and stays `null` when no active portal salesperson has the code.
- The OpenAPI contract (`OverdueClient`) and `openapi.json` are regenerated from the schema.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sales-dashboard`: the overdue clients list names each client's salesperson code.

## Impact

- **Business:** the sales manager can filter the overdue clients by any salesperson of the list, also one without a portal user.
- **API:** additive; one new required field in `OverdueClient`. Existing clients that ignore unknown fields keep working; the manager app (MOB-01) does not read this route.
- **Security:** none; the route keeps its roles (GERENTE and FINANCEIRO), and the salesperson code is already exposed in `porVendedor` of the weekly summary.
- **Database migration:** none; the code is read from the existing `Cliente` column.
- **Observability:** none.
- **Documentation:** this change, `openapi.json`, and `docs/changes/add-overdue-client-salesperson-code.md`.

### In scope

- The new field in the overdue clients list, its contract, and its tests.

### Out of scope

- The dashboard screen (FRONT-07, web repository).
- A list of salespeople for the filter; the screen builds it from the items.
- Any change to the weekly summary.
