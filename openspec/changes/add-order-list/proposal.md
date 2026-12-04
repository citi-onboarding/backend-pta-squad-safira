## Why

The "My orders" screen (BACK-10, FRONT-04) lists the orders a user can follow: a salesperson their own portfolio's orders, the sales manager and the finance role every order. Today the API only reads one order by id (`GET /pedidos/{id}`), so the portal has no way to list them. The web client needs the contract first to build the screen against a mock.

## What Changes

- Add `GET /pedidos`, the paged order list. `POST /pedidos` (open a draft) already uses the same path and does not change.
- Optional query filters, all combined: `busca` (contains, in the client's company name, ERP code, or CNPJ), `status` (one order status), `codigoVendedor` (one portfolio), and `pagina`. There is no page size in the query, as in `GET /clientes`.
- `codigoVendedor` applies only to the sales manager and the finance role. A salesperson's value is ignored and they always get their own portfolio (RN-08).
- Fixed order: newest creation time first, ties by id ascending.
- Response `OrderPage` `{ itens, total, pagina, tamanhoPagina }` with `tamanhoPagina` 25, the same shape as `CustomerPage`. Each `OrderListItem` carries `id`, `numero`, `cliente { id, codigoErp, razaoSocial }`, `vendedor { codigoVendedor, nome }`, `criadoEm`, `status`, `numeroErp`, and `totalCentavos`, with the field names of `Order`.
- The 400, 401, and 403 answers are published with a description only, as in the other routes.
- This first pull request publishes the contract only. The route and the service come in a second pull request on the same change.

## Capabilities

### New Capabilities

- `order-list`: listing the orders a user can see, with search, status and portfolio filters, a fixed order, and paging.

### Modified Capabilities

None.

## Impact

- Business: salespeople follow their orders without opening each one; the manager and finance see every portfolio (RN-08).
- API: one new read-only operation, `GET /pedidos`, and the new `OrderPage` and `OrderListItem` components in `openapi.json`. Existing operations and `Order` are unchanged.
- Database: no migration. The implementation reads `Pedido`, `Cliente`, and `Usuario`.
- Security: the route requires a session; the administrator and a salesperson without a salesperson code get 403, as in `GET /pedidos/{id}`. The portfolio is decided by the server from the session, never by the query, for a salesperson.
- Observability: no new log lines. The search term is not logged.
- Documentation: change summary in `docs/changes/add-order-list.md` at consolidation. No ADR expected.

## In scope

- Contract pull request: Zod schemas, OpenAPI registration, contract tests, and the regenerated `openapi.json`.
- Implementation pull request: repository, service, router, unit, route, and integration tests.

## Non-goals

- Filters by date or total, a page size in the query, or other sort orders.
- Order actions from the list (approve, refuse, resend).
- The portal screen (FRONT-04).
