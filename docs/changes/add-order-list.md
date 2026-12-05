---
change_id: add-order-list
date: 2026-12-04
status: in-progress
owners: [Gabriel Freitas de Albuquerque]
tags: [orders, portfolio, api, back-10]
related_adrs: []
openspec_change: openspec/changes/add-order-list/
---

# Order list API (BACK-10)

## Objective

Let users follow their orders without opening each one: a salesperson lists the orders of the clients in their own portfolio, including the ones the sales manager created for those clients, and the sales manager and finance list every order (US-009, US-010, RN-08). The client profile also shows the date of the client's last order (RN-17).

## Change made

- `src/modules/orders/`:
  - `GET /pedidos?cliente=&clienteId=&status=&vendedor=&pagina=` answers `OrderPage` (25 per page). The service decides the portfolio from the session: a salesperson gets their own, the sales manager and finance get every portfolio or the one chosen with `vendedor`. A salesperson who sends a non-empty `vendedor` gets `403` (`OrderListForbiddenError`).
  - `GET /pedidos/vendedores` (sales manager and finance) answers the salesperson codes of the clients that have at least one order, as the DocuData card asks, each with the name of the active salesperson user with that code or `null`, ordered by code.
  - Both routes are registered before `GET /pedidos/{id}`.
  - `orders.repository.ts`: one Prisma query applies the filters, the order (`criadoEm` desc, `id` asc), and the page in the database, with the count in the same transaction. The client search uses the shared `LIKE` escape, so `%` and `_` are literal.
- `src/modules/customers/`: `CustomerProfile.ultimoPedidoEm` is the maximum `Titulo.emissao` of the client, of any origin, or `null`.
- `src/shared/database/cnpj-search-digits.ts`: the rule that reads a search term as CNPJ digits (only digits and punctuation, at least 3 digits), moved from the client search so both searches share it.
- No migration, no new log line, and no ERP call. The request log keeps the path without the query string, so the search term is never logged.

## Resulting behavior

- Patrícia lists the orders of C9001 and C9002 (her portfolio), including the RASCUNHO that Fernanda created for C9001 with `criadoPor` Fernanda, and never the orders of Juliana's clients. With `status=RASCUNHO` she sees only her drafts.
- Fernanda and Sérgio list every order; `vendedor=Juliana Freitas` narrows the list to Juliana's clients.
- `clienteId` of a client outside the portfolio answers an empty page, not `403` or `404`.
- `cliente` finds by company name or ERP code ignoring case, and by CNPJ with or without punctuation; `C0001` is not read as a CNPJ.
- A search of only spaces behaves as if it were omitted, for `cliente` and `vendedor`, including a salesperson's `vendedor` (no `403`).
- 30 matching orders: page 1 has 25, page 2 has 5, and page 3 answers `200` with no items and `total` 30.
- The administrator gets `403` on both routes; a salesperson gets `403` on `/pedidos/vendedores`.
- A client with a spreadsheet receivable issued on 2026-09-10 and an ERP one on 2026-11-20 shows `ultimoPedidoEm` 2026-11-20.

### Checklist and the test of each item

| Item                                                     | Test                                                                                                                                                                                                                                               |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portfolio, with the manager's order for a client         | `orders.test.ts` "lists a salesperson's portfolio, including the manager's order for their client"; integration "lists Patrícia's portfolio, including the manager's order for C9001, newest first"                                                |
| Every portfolio for manager and finance; `vendedor`      | "lists every portfolio for the sales manager and finance"; "filters the sales manager's list by salesperson"; integration equivalents                                                                                                              |
| `vendedor` from a salesperson → 403                      | "refuses the salesperson filter %s from a salesperson"; router "responds 403 with Problem Details when a salesperson sends the salesperson filter"; integration "answers 403 to a salesperson who sends the salesperson filter"                    |
| `clienteId`, status, search, CNPJ, `%` and `_`, combined | "filters by client id and gives an empty page for a client outside the portfolio"; "filters by status"; "searches the CNPJ with or without punctuation"; "matches % and _ as ordinary characters"; "combines the filters"; integration equivalents |
| Order with ties and paging                               | "orders newest first and ties by id ascending"; "answers pages of 25 with the real total, and an empty page past the last one"; integration "pages 25 orders at a time in the database"                                                            |
| 400 for invalid input, unknown parameter                 | router "responds 400 with Problem Details to %s" (10 cases)                                                                                                                                                                                        |
| `/pedidos/vendedores`                                    | "lists the portfolios that have orders, with the name or null"; router "responds 200 with the salespeople to %s", "is never read as an order id"; integration "lists the portfolios that have orders to the manager"                               |
| `ultimoPedidoEm` (RN-17)                                 | `customers.test.ts` "shows the latest receivable issue date of the client as the last order"; integration "shows the latest receivable issue date of either origin as the last order (RN-17)"                                                      |

## Impact

- API: implements the contract published in pull request #41 without changing it. `openapi.json` does not change.
- Web: FRONT-06 (Bia) and FRONT-17 (Luana) can switch from the mock to the real routes once this is merged.
- Database: read-only queries on `Pedido`, `Cliente`, `Usuario`, and `Titulo`. There is no index on `Pedido.criadoEm`; at the expected volume the sort is cheap, and an index would need a migration, which this change does not have.
- `orders.service.ts`, `orders.repository.ts`, `orders.router.ts`, and `orders.schemas.ts` are also changed by BACK-08 (#37, #40). BACK-08 merged first; the implementation branch merged it through #41 on 2026-12-05, keeping both sides.

## Validations executed

Run on 2026-12-05 after merging #41 (which carries BACK-08), all passed:

- `pnpm format:check`: all files formatted.
- `pnpm verify`: typecheck and lint clean; 70 files, 1148 unit tests; architecture 3 tests; `openspec validate --all --strict`, OpenAPI and skills checks clean.
- `pnpm test:coverage`: 1148 tests, thresholds met.
- `pnpm test:integration` (Docker, PostgreSQL 17): 11 files, 137 tests.
- `pnpm build`: passed.

## Related artifacts

- Proposal: `openspec/changes/add-order-list/proposal.md`
- Specs: `openspec/changes/add-order-list/specs/order-list/spec.md`, `openspec/changes/add-order-list/specs/customer-profile/spec.md`
- Design: `openspec/changes/add-order-list/design.md`
- Tasks: `openspec/changes/add-order-list/tasks.md`
- ADR: Not applicable. The change follows the existing paged search and portfolio patterns.

## Usage

- `GET /pedidos?status=RASCUNHO&pagina=1` with a session cookie.
- `GET /pedidos?clienteId=<uuid>` for the orders in the client profile.
- `GET /pedidos/vendedores`, then `GET /pedidos?vendedor=<codigoVendedor>` as the sales manager or finance.

## Implementation notes

- The names in `vendedor.nome` come only from active users with the role `VENDEDOR`, as in `GET /pedidos/{id}`.
- `criadoPor` is the user stored in `Pedido.vendedorId`, the user who opened the draft.
