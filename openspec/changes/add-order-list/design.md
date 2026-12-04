# Design: Order list

## Context

- `GET /clientes` publishes a paged search: a strict query (`busca`, `pagina` with a fixed maximum), a fixed page size in the response as a literal, and the `CustomerPage` component. The order list follows the same pattern.
- The orders module (BACK-06 to BACK-08) publishes `Order`, with `cliente { id, codigoErp, razaoSocial, status }`, `vendedor { codigoVendedor, nome }`, `numero`, `numeroErp`, `totalCentavos`, `status`, and `criadoEm`.
- `POST /pedidos` already exists. Adding the `get` operation to the same path does not change it.
- The other routes publish 400, 401, and 403 with a description only.

## Goals / Non-Goals

Goals: publish a contract the web client can mock, reusing the `Order` field names and the `CustomerPage` shape. Non-goals: the route and the service (second pull request).

## Decisions

### Contract first, two pull requests

The contract goes to `develop` alone so FRONT-04 can start with a mock, as the sales dashboard did. The route is not registered in the application until the second pull request.

### Query

- `busca`: trimmed, at most 100 characters, contains match on the client's company name, ERP code, or CNPJ digits. Empty or only spaces is the same as absent: the schema trims the value and the service treats an empty string as no filter, as the client search does.
- `status`: one value of `StatusPedido`; any other value answers 400.
- `codigoVendedor`: ignored without an error for the salesperson role (RN-08); free text, trimmed, at most 100 characters, because the ERP writes the salesperson's name as the code (as in the dashboard filter). Empty or only spaces is the same as absent: the schema trims the value and the service treats an empty string as no filter, as the client search does.
- `pagina`: whole number from 1 to 10,000, default 1. A page past the last one answers 200 with no items, as in `GET /clientes`. 10,000 pages of 25 orders is far above the expected volume and keeps absurd numbers from reaching the database.
- The query is strict, so an unknown parameter (for example a page size) answers 400.
- No regular expression is published: every rule is a length, an enum, or a number range.

### Response

- `OrderPage { itens, total, pagina, tamanhoPagina }`, `tamanhoPagina` the literal 25.
- `OrderListItem` uses the names of `Order`: the client is `cliente { id, codigoErp, razaoSocial }` (the task text says "codigo, nome"; the `Order` names win, so the web client reuses its types). The salesperson shape `{ codigoVendedor, nome }` is extracted into one unregistered Zod object that both `Order` and `OrderListItem` use, so `openapi.json` for `Order` does not change.
- Plain objects, no `allOf` and no extension of a registered strict object.
- Order: `criadoEm` descending, then `id` (ascending) for a stable page.

### Errors

The 400, 401, and 403 of `GET /pedidos` are published with a description only, as in `GET /clientes` and the other order routes. `problemHandler` still answers them as RFC 9457 Problem Details at runtime.

### Examples

`OrderPage` publishes a complete example. A contract test parses it with its Zod schema, so an example that drifts from the schema fails the build.

## Risks / Trade-offs

- A salesperson's `codigoVendedor` is ignored instead of answering 400 or 403 → the screen can send the same query for every role, and a salesperson can never widen their portfolio (RN-08).

## Migration Plan

Not applicable: no migration and no change to existing operations.

## Open Questions

None.
