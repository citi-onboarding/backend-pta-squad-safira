# Design: Order list

## Context

- `GET /clientes` publishes a paged search: a strict query (`busca`, `pagina` with a fixed maximum), a fixed page size in the response as a literal, and the `CustomerPage` component. The order list follows the same pattern.
- The orders module (BACK-06 to BACK-08) publishes `Order`, with `cliente { id, codigoErp, razaoSocial, status }`, `vendedor { codigoVendedor, nome }`, `numero`, `numeroErp`, `totalCentavos`, `status`, and `criadoEm`.
- `GET /clientes/{id}` publishes `CustomerProfile.ultimoPedidoEm`, always null until now.
- `Order.criadoPor` already publishes the user as `{ id, nome }` (`userRefSchema` in `orders.schemas.ts`).
- `POST /pedidos` already exists. Adding the `get` operation to the same path does not change it.
- The other routes publish 400, 401, and 403 with a description only.

## Goals / Non-Goals

Goals: publish a contract the web client can mock, reusing the `Order` field names and the `CustomerPage` shape. Non-goals: the route and the service (second pull request).

## Decisions

### Contract first, two pull requests

The contract goes to `develop` alone so FRONT-06 (the "My orders" list and the client profile) and FRONT-17 can start with a mock, as the sales dashboard did. The route is not registered in the application until the second pull request.

### Scope

- Salesperson: the orders of the clients whose `codigoVendedor` is theirs (RN-08), whoever created the order, so the orders the sales manager created for those clients are included.
- Sales manager and finance: every order.
- Administrator: 403 on any call, with or without filters.
- The scope follows the DocuData card and RN-08 (the portfolio), not the "orders they created" text of US-009: a salesperson also sees the orders the sales manager created for their clients.

### Query

- Names follow the DocuData card: `cliente`, `clienteId`, `status`, `vendedor`, `pagina`.
- `cliente`: trimmed, at most 100 characters, contains match on the client's company name, ERP code, or CNPJ digits. `%` and `_` are ordinary characters, never wildcards (the implementation escapes them). Empty or only spaces is the same as absent: the schema trims the value and the service treats an empty string as no filter, as the client search does.
- `clienteId`: optional uuid, the same format as `Order.cliente.id`. A client the user cannot see gives an empty page, never 403 or 404, so the list does not reveal whether the client exists.
- `status`: one value of `StatusPedido`; any other value answers 400.
- `vendedor`: a `codigoVendedor` from `GET /pedidos/vendedores`. The ERP has no salesperson code: `codigoVendedor` holds the salesperson's name in the ERP, such as "Patrícia Lins", so the examples use names and the client sends the value URL-encoded (PM review of PR #41, criticos.md). A salesperson who sends a non-empty value gets 403, so the screen hides the filter for them and a salesperson can never widen their portfolio (RN-08). Free text, trimmed, at most 100 characters, because the ERP writes the salesperson's name as the code (as in the dashboard filter). Empty or only spaces is the same as absent: the schema trims the value and the service treats an empty string as no filter, as the client search does.
- `pagina`: whole number from 1 to 10,000, default 1. A page past the last one answers 200 with no items, as in `GET /clientes`. 10,000 pages of 25 orders is far above the expected volume and keeps absurd numbers from reaching the database.
- The query is strict, so an unknown parameter (for example a page size) answers 400.
- No regular expression is published: every rule is a length, an enum, or a number range.

### Response

- `OrderPage { itens, total, pagina, tamanhoPagina }`, `tamanhoPagina` the literal 25.
- `OrderListItem` carries `criadoPor { id, nome }` with `userRefSchema`, the same user shape as `Order.criadoPor`, so the screen shows when the manager created the order.
- `OrderListItem` uses the names of `Order`: the client is `cliente { id, codigoErp, razaoSocial }`, so the web client reuses its types. The salesperson shape `{ codigoVendedor, nome }` is extracted into one unregistered Zod object that both `Order` and `OrderListItem` use, so `openapi.json` for `Order` does not change.
- Plain objects, no `allOf` and no extension of a registered strict object.
- Order: `criadoEm` descending, then `id` (ascending) for a stable page.

### Salespeople of the filter

`GET /pedidos/vendedores` answers `[{ codigoVendedor, nome }]` (`OrderSalespeople`), with `nome` null when no active salesperson user has the code, as in `OrderListItem.vendedor`, with 200, 401, and 403 (salesperson and administrator). It is registered before `GET /pedidos/{id}` so `vendedores` is never read as an order id.

### Last order of the client

`CustomerProfile.ultimoPedidoEm` (`GET /clientes/{id}`) is the latest `Titulo.emissao` of the client, from any origin, ERP or spreadsheet (RN-17), or null when the client has no receivable. It respects the RN-17 cutoff: receivables issued from 01/10/2026 come from the ERP and earlier ones from the spreadsheet. The cutoff is applied when receivables are written (DATA-03 discards spreadsheet receivables from that date, and the ERP only has receivables from it), so the query takes the maximum with no filter on origin and the published description does not need to cite the cutoff. Only the description changes in the contract; the type stays a nullable date-time.

### Errors

The 400, 401, and 403 of `GET /pedidos` are published with a description only, as in `GET /clientes` and the other order routes. `problemHandler` still answers them as RFC 9457 Problem Details at runtime.

### Examples

`OrderPage` publishes a complete example. A contract test parses it with its Zod schema, so an example that drifts from the schema fails the build.

## Risks / Trade-offs

- A salesperson's `vendedor` answers 403 instead of being ignored → the screen must not send it for a salesperson, but a wrong client fails loudly instead of silently showing a different list.

## Migration Plan

Not applicable: no migration and no change to existing operations.

## Open Questions

None.
