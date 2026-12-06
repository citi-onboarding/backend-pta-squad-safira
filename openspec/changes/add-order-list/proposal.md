## Why

The "My orders" screen (BACK-10; the "My orders" list and the client profile in FRONT-06, and FRONT-17) lists the orders a user can follow: a salesperson the orders of the clients in their own portfolio, including the ones the sales manager created for them, and the sales manager and the finance role every order. Today the API only reads one order by id (`GET /pedidos/{id}`), so the portal has no way to list them. The web client needs the contract first to build the screen against a mock.

## What Changes

- Add `GET /pedidos`, the paged order list. `POST /pedidos` (open a draft) already uses the same path and does not change.
- Optional query filters, all combined: `cliente` (contains, in the client's company name, ERP code, or CNPJ; `%` and `_` are ordinary characters), `clienteId` (one client, the uuid of `Order.cliente.id`), `status` (one order status), `vendedor` (one portfolio, by `codigoVendedor`, which holds the salesperson's name in the ERP), and `pagina`. There is no page size in the query, as in `GET /clientes`.
- `vendedor` is only for the sales manager and the finance role. A salesperson who sends a non-empty value gets 403; without it, or with it empty, they get their own portfolio (RN-08).
- Add `GET /pedidos/vendedores`, the salespeople `[{ codigoVendedor, nome }]` the manager and finance pick the `vendedor` filter from, registered before `GET /pedidos/{id}`.
- In the client profile (`CustomerProfile`, `GET /clientes/{id}`), `ultimoPedidoEm` becomes the latest `Titulo.emissao` of the client, from any origin (RN-17), or null when there is none, instead of always null.
- Fixed order: newest creation time first, ties by id ascending.
- Response `OrderPage` `{ itens, total, pagina, tamanhoPagina }` with `tamanhoPagina` 25, the same shape as `CustomerPage`. Each `OrderListItem` carries `id`, `numero`, `cliente { id, codigoErp, razaoSocial }`, `vendedor { codigoVendedor, nome }`, `criadoEm`, `status`, `numeroErp`, `totalCentavos`, and `criadoPor { id, nome }`, with the field names of `Order`.
- The 400, 401, and 403 answers are published with a description only, as in the other routes.
- This first pull request publishes the contract only. The route and the service come in a second pull request on the same change.

## Capabilities

### New Capabilities

- `order-list`: listing the orders a user can see, with search, status and portfolio filters, a fixed order, and paging.

### Modified Capabilities

- `customer-profile`: the date of the client's last order is the latest receivable issue date, from any origin (RN-17).

## Impact

- Business: salespeople follow their orders without opening each one; the manager and finance see every portfolio (RN-08).
- API: two new read-only operations, `GET /pedidos` and `GET /pedidos/vendedores`, the new `OrderPage`, `OrderListItem`, and `OrderSalespeople` components in `openapi.json`, and a new description of `CustomerProfile.ultimoPedidoEm` (same type). `POST /pedidos` and `Order` are unchanged.
- Database: no migration. The implementation reads `Pedido`, `Cliente`, `Usuario`, and `Titulo`.
- Security: both routes require a session. On `GET /pedidos` the administrator (on any call), a salesperson without a salesperson code, and a salesperson who sends a non-empty `vendedor` get 403; on `GET /pedidos/vendedores` the salesperson and the administrator get 403. The portfolio is decided by the server from the session, never by the query, for a salesperson.
- Observability: no new log lines. The search term is not logged.
- Documentation: change summary in `docs/changes/add-order-list.md` at consolidation. No ADR expected.

## In scope

- Contract pull request: Zod schemas, OpenAPI registration, contract tests, and the regenerated `openapi.json`.
- Implementation pull request: repository, service, router, unit, route, and integration tests, `ultimoPedidoEm` in the client profile, and archiving `add-authentication-and-users`.

## Non-goals

- Filters by date or total, a page size in the query, or other sort orders.
- Order actions from the list (approve, refuse, resend).
- The portal screens (FRONT-06, the "My orders" list and the client profile, and FRONT-17).
