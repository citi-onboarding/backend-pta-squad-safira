---
change_id: add-order-assembly
date: 2026-11-30
status: in-progress
owners: [Gabriel Freitas de Albuquerque]
tags: [orders, products, credit, portfolio, api, back-06]
related_adrs: []
openspec_change: openspec/changes/add-order-assembly/
---

# Order assembly API (BACK-06)

## Objective

Let a salesperson build an order for a client of their portfolio in the portal: find active products, set quantities at the table price, and see the total next to the client's available credit, before the credit check (BACK-07) and the submission to the ERP (BACK-08) (RN-01, RN-06, RN-08, RN-13).

## Change made

- `src/modules/products/`: `GET /produtos?busca=&pagina=`, a search of active products by part of the description or the ERP code, 20 per page, for `VENDEDOR` and `GERENTE`.
- `src/modules/orders/`:
  - `POST /pedidos { clienteId }` opens a `RASCUNHO` (`201`) or returns the user's `RASCUNHO` for the client (`200`). Checks run in this order: client outside the portfolio `404`, client not `ATIVO` `422`, reuse, create. A `pg_advisory_xact_lock` per client and user serializes concurrent requests.
  - `GET /pedidos/{id}` returns the order with its client, portfolio salesperson, creator, items, total, credit position (`calcularLimiteDisponivel` on the local receivables), `disponivelAposPedidoCentavos`, and the history newest first.
  - `PUT /pedidos/{id}/itens { itens }` replaces the items. Lines of the same product are summed; prices come from the product table. Rules answer `422` with a `codigo` (`QUANTIDADE_INVALIDA`, `LIMITE_DE_ITENS`, `PRODUTO_INATIVO`, `PRODUTO_NAO_ENCONTRADO`, `VALOR_ACIMA_DO_PERMITIDO` when a subtotal or the total would pass 2147483647 cents, the `Int` limit of DATA-01; `produtoId` on line errors); a status other than `RASCUNHO` or `BLOQUEADO_POR_CREDITO` answers `409` `STATUS_NAO_EDITAVEL`. The write runs on the order row locked with `SELECT ... FOR UPDATE`; a `BLOQUEADO_POR_CREDITO` order goes back to `RASCUNHO` with a history entry. RN-12 does not have this transition; the PM approved it on 2026-11-30 (task BACK-06, "Decisões da PM").
  - Errors keep an English `title` and `detail` (AGENTS.md); the web client shows the prototype's texts from `codigo`.
- `src/shared/credit/credit-position.schemas.ts`: the `CreditPosition` schema, moved from `customers.schemas.ts` with no behavior change; one OpenAPI component for the client profile and the order.
- `src/shared/database/contains-ignoring-case.ts`: the `LIKE` escape of the searches, shared by `customers` and `products`.
- `prisma/migrations/20261130000000_add_order_number/`: `Pedido.numero`, unique and sequential. `prisma/migrations/20261130120000_add_item_position/`: `ItemPedido.posicao`, the line order. The earlier migrations are unchanged.
- `src/app/create-app.ts`: routers at `/produtos` and `/pedidos`. `openapi.json` regenerated.

## Resulting behavior

- Patrícia opens an order for C9001 (`201`), sets 2 × P9001 and 10 × P9002, and reopens it with both lines and total 105480. Opening C9001 again returns the same draft (`200`). C9002, which is `BLOQUEADO`, answers `422` `CLIENTE_BLOQUEADO`.
- A salesperson gets `404` for clients and orders of another portfolio; the sales manager reaches every portfolio; finance only reads orders; the administrator has no access.
- Concurrent `POST`s for the same client and user leave one draft; concurrent `PUT`s leave the complete list of one request.
- A `BLOQUEADO_POR_CREDITO` order with an existing draft: `POST` creates a new draft, and `PUT` on the blocked order brings it back to `RASCUNHO`.
- A draft whose client became `BLOQUEADO` after it was opened still accepts items; the credit check (BACK-07) blocks it when the salesperson sends it (US-006).

### Checklist and the test of each item

Unit tests of the service (`src/modules/orders/orders.test.ts`):

| Item                                                           | Test                                                                                                                                                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repeated product summed                                        | "sums lines of the same product into one line"                                                                                                                                                          |
| Lines in the order the user entered                            | "keeps the lines in the order each product first appeared"                                                                                                                                              |
| 51st line → 422                                                | "refuses a 51st line with LIMITE_DE_ITENS and keeps the items"; "counts the lines after summing repeated products"                                                                                      |
| Quantity 0, fractional, above 9999 → 422                       | "refuses a quantity of %s with QUANTIDADE_INVALIDA and the product" (0, 1.5, 10000, −1); "refuses a summed quantity above 9999"; "refuses an invalid line even when the summed quantity would be valid" |
| Inactive product → 422                                         | "refuses an inactive product with PRODUTO_INATIVO and the product"; "refuses an unknown product with PRODUTO_NAO_ENCONTRADO and the product"                                                            |
| Amount above the database limit → 422                          | "refuses a line whose subtotal is above the database limit, with the product"; "refuses an order total above the database limit, without a product"                                                     |
| Server price, ignoring a price in the body                     | "uses the table prices and sums the subtotals"; "ignores a price sent in the body"                                                                                                                      |
| `PUT` in `ENVIANDO`, `ENVIADO_AO_ERP`, etc. → 409              | "refuses changes to an order in %s with STATUS_NAO_EDITAVEL" (six statuses); "answers STATUS_NAO_EDITAVEL before the rules of the items"; "checks the status on the locked row too"                     |
| `PUT` in `BLOQUEADO_POR_CREDITO` → `RASCUNHO` with history     | "brings a BLOQUEADO_POR_CREDITO order back to RASCUNHO and records it"                                                                                                                                  |
| `POST` creates with history from null to `RASCUNHO`            | "creates a RASCUNHO with no items and a history entry from no status"                                                                                                                                   |
| `POST` reuses the `RASCUNHO` of the same client and user (200) | "returns the RASCUNHO of the same client and user instead of creating one"; "does not reuse another user's draft"                                                                                       |
| `BLOQUEADO`/`INATIVO` client → 422 with its code               | "refuses a client that is not ATIVO (%s) with %s"; "refuses a blocked client before reusing its old draft"                                                                                              |
| `disponivelAposPedidoCentavos`                                 | "shows the credit left after the order"; "shows a negative credit after an order above the available credit"                                                                                            |
| Decision: `POST` with a blocked order creates another          | "creates a new draft when the user's order for the client is BLOQUEADO_POR_CREDITO"                                                                                                                     |
| Decision: `PUT` accepted with a client blocked after the draft | "accepts changes when the client became BLOQUEADO after the draft"                                                                                                                                      |
| History newest first                                           | "lists the history newest first"                                                                                                                                                                        |

Router tests (`orders.router.test.ts`, `products.router.test.ts`):

| Item                                               | Test                                                                                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401 without a session                              | "responds 401 to %s without a session" (three order routes); "responds 401 without a session" (`/produtos`)                                             |
| `GET /produtos` 403 for finance and administrator  | "responds 403 to %s"                                                                                                                                    |
| `POST` and `PUT` 403 for finance and administrator | "responds 403 to %s on %s"                                                                                                                              |
| `GET /pedidos/{id}` 403 only for the administrator | "responds 403 to %s on %s" (`ADMINISTRADOR`, `read`); "lets finance read an order"                                                                      |
| 404 for a client or order outside the portfolio    | "responds 404 for a client outside the portfolio"; "responds 404 for an order outside the portfolio" (`GET` and `PUT`)                                  |
| Malformed body → 400                               | "responds 400 to the body %o" (`POST` and `PUT`); "responds 400 to a malformed id"; "responds 400 to %o" (`/produtos`)                                  |
| Codes in the problem body                          | "responds 422 with the code of a blocked client"; "responds 409 with STATUS_NAO_EDITAVEL"; "responds 422 with the code and the product of a line error" |

Integration tests with PostgreSQL (`products.integration.test.ts`, `orders.integration.test.ts`):

| Item                                                                | Test                                                                                                                        |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Search only active products                                         | "never returns an inactive product"                                                                                         |
| `%` and `_` as plain characters                                     | "treats % and _ as plain characters"                                                                                        |
| "Done when" (Patrícia, C9001, P9001 and P9002, reopen; C9002 → 422) | "lets Patrícia build an order for C9001, reopen it, and see items and total"; "refuses a draft for C9002, which is blocked" |
| Two concurrent `POST`s → one draft                                  | "leaves one draft when the same user opens it twice at the same time"                                                       |
| Two concurrent `PUT`s → one complete list                           | "keeps the complete list of one of two item changes at the same time"                                                       |
| Reopened draft keeps the line order (P9002 before P9001)            | "reopens the draft with the lines in the order the user entered them"                                                       |
| Total above the database limit → 422, not 500                       | "answers 422, not 500, when the total would pass the database limit"                                                        |

## How to test

1. Run `pnpm db:migrate` and `pnpm db:seed`. The seed needs `SEED_PASSWORD` (see `.env.example`); the seed users sign in with it.
2. If the ERP sync has already run, run `pnpm db:seed` again. A full sync makes clients and products that are not in the ERP inactive (`deactivateClientesExcept` and `deactivateProdutosExcept` in `sync.repository.ts`), including C9001, C9002, P9001, and P9002, and the flow below would answer `CLIENTE_INATIVO`. The seed upserts them back with their seed status.
3. Sign in as Patrícia (`POST /auth/login`) and follow the flow:
   - `POST /pedidos` with the id of C9001 answers `201` with a `RASCUNHO`;
   - `PUT /pedidos/{id}/itens` with 2 of P9001 and 10 of P9002 answers `200`;
   - `GET /pedidos/{id}` shows the two lines and the total 105480;
   - `POST /pedidos` for C9001 again answers `200` with the same draft;
   - `POST /pedidos` with the id of C9002 answers `422` with `codigo` `CLIENTE_BLOQUEADO`.

## Impact

- **API:** four new routes; no existing route changes. The `CreditPosition` component and the client profile response are unchanged.
- **Database:** two additive migrations: `20261130000000_add_order_number` adds `Pedido.numero` (`SERIAL`, unique), and `20261130120000_add_item_position` adds `ItemPedido.posicao` (`INTEGER NOT NULL DEFAULT 0`). Both only add columns, so no existing table loses data.
- **Security:** every route requires a session; the portfolio comes from the signed-in user; prices and totals are computed in the server. No log lines were added.
- **Downstream:** FRONT screens use the contract and the problem codes; the credit check (BACK-07) and the submission to the ERP (BACK-08) start from drafts built here; the credit check blocks clients that stopped being `ATIVO` (US-006).
- **OpenSpec:** two new capabilities, `product-search` and `order-assembly`.

## Validations executed

All on 2026-11-30, on branch `feat/orderAssembly`:

- `pnpm format:check`: passed.
- `pnpm verify`: passed; 57 test files, 765 tests; typecheck, lint, architecture, `openspec validate --all --strict`, OpenAPI, and skills checks clean.
- `pnpm test:coverage`: 765 tests passed. Coverage is measured for `src/shared` only (`vitest.config.ts`): 99.28% statements, 95.23% branches, 98.73% functions, 99.62% lines.
- `pnpm test:integration`: 7 files, 75 tests passed with PostgreSQL.
- `pnpm build`: passed.
- `pnpm test:container` (the change has a migration): "Production container smoke test passed."; both migrations that existed then (`20261124000000_init` and `20261130000000_add_order_number`) applied.
- `openspec validate add-order-assembly --strict`: valid.
- Red, Green, and Refactor evidence is in `openspec/changes/add-order-assembly/tasks.md`.

- After adding `VALOR_ACIMA_DO_PERMITIDO` (2026-11-30): `pnpm format:check` passed; `pnpm verify` passed (57 files, 768 tests); `pnpm test:coverage` passed (768 tests; `src/shared` 99.28% statements, 95.23% branches); `pnpm test:integration` passed (7 files, 76 tests); `pnpm build` passed. `pnpm test:container` was not run again: no migration, Docker, or runtime delivery changed since the run above.

- After the line position (`ItemPedido.posicao`, 2026-11-30): `pnpm format:check` passed; `pnpm verify` passed (57 files, 770 tests); `pnpm test:coverage` passed (770 tests; `src/shared` 99.28% statements, 95.23% branches, 98.73% functions, 99.62% lines); `pnpm test:integration` passed (7 files, 77 tests); `pnpm build` passed; `pnpm test:container` passed ("Production container smoke test passed.", the three migrations applied, including `20261130120000_add_item_position`).

- After the review (Luana), 2026-11-30, with the history sorted only in the service: `pnpm format:check` passed; `pnpm verify` passed (57 files, 770 tests); `pnpm test:integration` passed (7 files, 77 tests), including "brings an order blocked by credit back to RASCUNHO and records it newest first"; `pnpm build` passed. `pnpm test:container` was not run: no migration changed.

## Related artifacts

- Proposal: `openspec/changes/add-order-assembly/proposal.md`
- Design: `openspec/changes/add-order-assembly/design.md`
- Specs: `openspec/changes/add-order-assembly/specs/product-search/spec.md`, `openspec/changes/add-order-assembly/specs/order-assembly/spec.md`
- Tasks: `openspec/changes/add-order-assembly/tasks.md`
- ADR: Not applicable (see Implementation notes).
- Previous change: `docs/changes/add-customer-search-and-profile.md` (BACK-05)

## Usage

- Salesperson or sales manager: `GET /produtos?busca=cabo`, `POST /pedidos` with `{ "clienteId": "<uuid>" }`, then `PUT /pedidos/<id>/itens` with `{ "itens": [{ "produtoId": "<uuid>", "quantidade": 2 }] }`.
- Anyone who reads orders (salesperson, sales manager, finance): `GET /pedidos/<id>`.
- On `409` or `422`, read `codigo` (and `produtoId` on line errors) to choose the text on the screen.

## Implementation notes

- **ADR evaluation:** none needed. The locks are local to the `orders` module and follow the database-lock approach of ADR-0003; the schema move and the shared escape are file moves with no behavior change.
- **Items order:** items come back in the order each product first appeared in the request (`ItemPedido.posicao`), so a reopened draft matches what the user entered (FRONT-04). Lines written before the column existed fall back to product description.
- **Quantity check:** each line and each sum must be a whole number from 1 to 9999, so 0 + 3 is refused instead of passing as 3.
- **Contract branch:** the contract was published from `feat/orderContract` before this branch, so the screens could start from it.
