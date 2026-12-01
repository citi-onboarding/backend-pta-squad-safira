## Why

A salesperson needs to build an order for a client of their portfolio in the portal: find products, set quantities, and see the total next to the client's available credit before sending it (task BACK-06, RN-01, RN-06, RN-08). The credit check (BACK-07), the submission to the ERP (BACK-08), and the order screens (FRONT) all start from an order draft, so this API comes first.

## What Changes

- Add `GET /produtos?busca=&pagina=`: a search of active products by part of the description or the ERP code, 20 per page, for salespeople and the sales manager.
- Add `POST /pedidos { clienteId }`: opens an order draft (`RASCUNHO`) for a client of the user's portfolio, answering `201`. When the same user already has an open order for the same client, in `RASCUNHO` or `BLOQUEADO_POR_CREDITO`, it answers `200` with that order instead of creating another one. A `BLOQUEADO` or `INATIVO` client answers `422`.
- Add `GET /pedidos/{id}`: the order with its number, status, client, portfolio salesperson, creator, items, total, ERP number, the client's credit position, the credit left after the order, and the status history.
- Add `PUT /pedidos/{id}/itens { itens }`: replaces the order's items. Prices come from the product table in the server, never from the request. Repeated products are summed into one line (RN-06). Quantities must be whole numbers from 1 to 9999, an order has at most 50 lines, and every product must be active; otherwise `422`. A subtotal or a total above 2147483647 cents, the largest amount the database stores, answers `422` `VALOR_ACIMA_DO_PERMITIDO`. Only `RASCUNHO` and `BLOQUEADO_POR_CREDITO` orders accept new items; any other status answers `409`. A `BLOQUEADO_POR_CREDITO` order goes back to `RASCUNHO` when its items change. The items come back in the order the user entered them.
- Record every status change of an order (creation included) in the status history with the user, so the order timeline shows who did what.
- Add an order number (`Pedido.numero`), a sequential integer the screens show, through a new additive migration.
- Move the `CreditPosition` response schema from the `customers` module to `src/shared/credit`, so the `orders` module uses the same schema without importing another module. The OpenAPI component and the client profile response do not change.
- Publish the four routes in `openapi.json` before the implementation, so the order screens can start from the contract.

## Capabilities

### New Capabilities

- `product-search`: finding active products by description or ERP code, page by page.
- `order-assembly`: opening an order draft for a client, setting its items with server prices and the order rules, and reading the order with its credit position and status history.

### Modified Capabilities

None. The client profile keeps the same response; only the place of its credit schema changes.

## Impact

- Business: salespeople build orders in the portal with the table price and see whether the client's credit covers the order before sending it.
- API: four new routes under `/produtos` and `/pedidos`, documented in `openapi.json`. No existing route changes; the `CreditPosition` component stays the same.
- Database: two additive migrations: one adds `Pedido.numero` (unique, sequential), and the other adds `ItemPedido.posicao` (the line order, default 0). `20261124000000_init` is not edited. The tables `Pedido`, `ItemPedido`, and `HistoricoStatus` already exist (DATA-01).
- Security: every route requires a session (BACK-01). The portfolio comes from the signed-in user (RN-08); an order or client outside it answers `404`. Prices and totals are computed in the server, so a request cannot set them.
- Observability: no new log lines. Order items, prices, and client data are never logged.
- Documentation: change summary in `docs/changes/add-order-assembly.md`. No ADR expected: the change follows the module pattern of BACK-05 and keeps its locks inside one module.

## In scope

- The `products` and `orders` modules (schemas, OpenAPI, repository, service, router, tests) and their registration in the application.
- The shared `CreditPosition` schema in `src/shared/credit/credit-position.schemas.ts`.
- The migrations for `Pedido.numero` and `ItemPedido.posicao`.
- Unit, router, and PostgreSQL integration tests, including concurrent requests.

## Non-goals

- The credit check (BACK-07) and the submission to the ERP (BACK-08), with its idempotent submission key, and the finance approval (later tasks). This change never moves an order out of `RASCUNHO` except back from `BLOQUEADO_POR_CREDITO`.
- Blocking item changes when the client stopped being `ATIVO` after the draft was opened: that check belongs to the credit check (BACK-07), when the salesperson sends the order (US-006).
- Listing orders, deleting or cancelling a draft, and order documents.
- Filling `ultimoPedidoEm` in the client profile.
- Product categories as a filter, stock, discounts, or price negotiation.
- Accent-insensitive product search (same reason as in BACK-05).
- The order screens (FRONT tasks).
