# Design: Order assembly

The decisions below follow task BACK-06, RN-01, RN-06, RN-08, and RN-13, and the patterns of BACK-01 (session and portfolio) and BACK-05 (module, search, credit). See `proposal.md` for the motivation and the specs for the observable behavior.

## Context

- DATA-01 created `Pedido` (with `status`, `totalCentavos`, `numeroErp`, and `vendedorId`, a `Usuario`), `ItemPedido` (unique per order and product), and `HistoricoStatus` (`de` nullable, `para`, `usuarioId`, `motivo`, `em`). `Pedido` has no number for the screens yet.
- BACK-01 provides the session middleware, `requireRole`, `clientPortfolioFilter`, and `canAccessClient` in `src/shared/http/require-role.ts`.
- BACK-05 provides `calcularLimiteDisponivel` in `src/shared/credit/available-credit.ts` and the `CreditPosition` response schema, today inside `customers.schemas.ts`.
- BACK-03 fills products (`ativo`, `precoTabelaCentavos`) and BACK-04 fills receivables. The seed has the salesperson Patrícia, the clients C9001 (`ATIVO`) and C9002 (`BLOQUEADO`), and the products P9001 and P9002.
- Modules must not import other modules.

## Goals / Non-Goals

**Goals:**

- A contract published before the implementation, so the order screens can start.
- Prices, subtotals, and totals computed only in the server.
- Concurrent requests that never create two drafts or mix two item lists.

**Non-Goals:**

- The credit check (BACK-07), the submission to the ERP (BACK-08), and the finance flow (later tasks).
- Listing, cancelling, or deleting orders.

## Decisions

### Modules and contract

- Two modules, generated with `pnpm gen:module products` and `pnpm gen:module orders`, following `src/modules/customers/`: schemas, OpenAPI registration, repository, service, router, and tests. The generated `import { z } from "zod"` is replaced by `../../shared/http/openapi-zod.js`, as in every module, so schemas carry OpenAPI metadata.
- Routes: `GET /produtos?busca=&pagina=`, `POST /pedidos`, `GET /pedidos/{id}`, and `PUT /pedidos/{id}/itens`. JSON properties use the Portuguese domain names (`precoTabelaCentavos`, `totalCentavos`, `disponivelAposPedidoCentavos`).
- Product page: `{ itens, total, pagina, tamanhoPagina }` with `tamanhoPagina` fixed at 20 and `pagina` from 1 to 10000, as in BACK-05. Each item: `id`, `codigoErp`, `descricao`, `categoria`, `unidade`, `precoTabelaCentavos`.
- Order: `id`, `numero`, `status`, `cliente { id, codigoErp, razaoSocial, status }`, `vendedor { codigoVendedor, nome | null }`, `criadoPor { id, nome }`, `itens [{ produtoId, codigoErp, descricao, unidade, quantidade, precoUnitarioCentavos, subtotalCentavos }]`, `totalCentavos`, `numeroErp | null`, `credito` (`CreditPosition`), `disponivelAposPedidoCentavos`, `historico [{ de | null, para, usuario { id, nome }, motivo | null, em }]`, `criadoEm`, `atualizadoEm`. The same schema answers `POST` (`201` or `200`), `GET`, and `PUT` (`200`).
- Every route documents `400` (shape), `401`, and `403`; the order routes also document `404`; `PUT` documents `409` (status that does not accept item changes); `POST` and `PUT` document `422` (rules). Every response is parsed by its schema before it is sent.
- `criadoPor` is `Pedido.vendedorId`, the user who opened the draft (DATA-01 named the column after the usual case, a salesperson). `vendedor` is the client's portfolio: `Cliente.codigoVendedor` and the name of the active `VENDEDOR` user with that code, or `null`, as in the client profile.

### Shared `CreditPosition` schema

- `creditPositionSchema` moves from `customers.schemas.ts` to `src/shared/credit/credit-position.schemas.ts`, next to the rule it describes, and both modules import it from there. Modules must not import each other, and a copy in `orders` would register a second OpenAPI component or drift from the first.
- The move changes no behavior: same fields, same descriptions, same OpenAPI component name `CreditPosition`, registered once, and the client profile response is unchanged. The customers OpenAPI test keeps checking the component.

### Codes for the web client, detail in English (AGENTS.md)

- Every `422` of a rule and the `409` of a status carry, besides the Problem Details fields, a `codigo` (through the `HttpProblem` extensions): `CLIENTE_BLOQUEADO`, `CLIENTE_INATIVO`, `QUANTIDADE_INVALIDA`, `LIMITE_DE_ITENS`, `PRODUTO_INATIVO`, `PRODUTO_NAO_ENCONTRADO`, `VALOR_ACIMA_DO_PERMITIDO`, or `STATUS_NAO_EDITAVEL` (`409`). Line errors (`QUANTIDADE_INVALIDA`, `PRODUTO_INATIVO`, `PRODUTO_NAO_ENCONTRADO`, and `VALOR_ACIMA_DO_PERMITIDO` for a subtotal) also carry `produtoId`.
- A product id that matches no product answers `PRODUTO_NAO_ENCONTRADO`, not `PRODUTO_INATIVO` (developer decision, 2026-11-30). An inactive product exists and may come back after a sync; an unknown id points to a stale screen or a bad request. Separate codes let the screen say which one happened.
- `VALOR_ACIMA_DO_PERMITIDO` (`422`, developer decision, 2026-11-30): `subtotalCentavos` and `totalCentavos` are `Int` columns (DATA-01), so they hold at most 2147483647 cents. The quantity and line limits do not keep the total below it: 50 lines of 9999 units at 4750 cents give 2374762500. The service checks every subtotal and the total before writing, so the database never fails with an overflow (a `500`) and the screen can say why. A subtotal above the limit carries its line's `produtoId`; a total above it carries none, because no single line causes it.
  - Alternative rejected: a migration to `BigInt` columns. It changes the DATA-01 schema and every reader of these columns for amounts DistriLux does not sell.
- `title` and `detail` are in English, as AGENTS.md requires for errors. The web client shows the prototype's texts (for example "Cliente bloqueado: não pode receber pedido novo.") from the code, never from the detail, so the detail can change without breaking the screen.
- Each code has its own `type` URI in the pattern of `problem.ts`: `https://distrilux.dev/problems/client-blocked`, `client-inactive`, `invalid-quantity`, `too-many-items`, `inactive-product`, `product-not-found`, `amount-too-large`, and `order-not-editable`.
- The OpenAPI document publishes an `OrderProblem` schema (`codigo` as an enum, `produtoId` optional) for the `409` and `422` answers of the order routes.
- Alternative rejected: the prototype's Portuguese texts in `detail`. It breaks the AGENTS.md rule and ties the screen to a free text.

### Rules answer 422 in the service; the schema checks only the shape

- The `PUT` body schema checks the shape only: `itens` is a list of `{ produtoId: uuid, quantidade: number }`. The quantity range (whole number from 1 to 9999), the 50-line limit, and active products are checked in the service and answer `422`.
- Reason: `problemHandler` answers `400` to any `ZodError`, and the task checklist asks for `422` for these rules. A body that cannot be read (no list, a missing or malformed `produtoId`, a quantity that is not a number) stays `400`, because the request did not follow the contract at all.
- Line objects are not strict: unknown properties such as a unit price are dropped by the schema, so a price in the request is ignored, never used and never an error (the task asks the server to ignore it). The request object itself stays strict.
- Alternative rejected: Zod refinements with a custom error mapped to `422`. It would make `problemHandler` read issue codes and mix shape and business errors in one place.

### 51 lines are counted after summing repeated products

- The service checks each line's quantity, sums the lines of the same product, checks each summed quantity, then the 50-line limit, then the products in request order (a product that does not exist before one that is inactive), and last the amounts: each subtotal, then the total, against 2147483647 cents.
- Reason: RN-06 says one line per product per order (`ItemPedido` is unique per order and product), so the limit is about the lines the order will have. A request with 51 lines that name 50 products makes a valid order of 50 lines. The summed quantity is what the order stores, so it is checked against 9999.
- Each line is checked before the sum too (implementation, 2026-11-30): a line of 0 or −1 is never a valid request, and summing must not hide it (0 + 3 would pass as 3).

### Locks: advisory lock on `POST`, row lock on `PUT`

- `POST /pedidos` runs in a transaction that first takes `pg_advisory_xact_lock` on a key made from the client id and the user id, then looks for a `RASCUNHO` of that client and user and creates one if there is none. Reason: there is no row to lock before the draft exists, and a unique index cannot express "at most one `RASCUNHO` per client and user" without a partial index on the DATA-01 schema. The lock is released at the end of the transaction, so a second request waits and then finds the first one's draft.
- `PUT /pedidos/{id}/itens` runs in a transaction that reads the order with `SELECT ... FOR UPDATE`, checks its status, deletes its items, creates the new ones, writes the total, and records the history when the status changes. Reason: the order row exists, so locking it serializes every change of that order and nothing else; the second request sees the first one's result and replaces it whole, never mixing the two lists.
- Alternative rejected: optimistic concurrency with a version column. It needs another migration and makes the screen retry; the volume of concurrent edits of one order is tiny.

### Order of the `PUT` checks: 404, 409, 422, write

- The order is loaded and checked against the portfolio (`404`), then its status (`409`), then the rules (`422`), and only then are the items written. The status is checked again on the locked row, because another request may send the order between the read and the lock.
- Reason: an order that no longer accepts changes answers `409` whatever the items are, so the screen does not ask the salesperson to fix lines of an order that cannot change.

### Order of the `POST` checks: 404, 422, reuse, create

- The client is looked up with the user's portfolio filter: outside it, `404`. Then a client that is not `ATIVO` answers `422`. Then an existing `RASCUNHO` or `BLOQUEADO_POR_CREDITO` order of the same client and user is returned with `200`. Only then is a draft created with `201`.
- Reason: `404` first keeps a client of another portfolio indistinguishable from a missing one, as in BACK-05, so its status is never revealed. `422` before the reuse means a blocked or inactive client never gets a draft back through this route, even an old one; the old draft can still be read by its id.

### Only `RASCUNHO` is reused

- `POST /pedidos` with an existing `BLOQUEADO_POR_CREDITO` order of the same client and user returns that order with `200`. Creating a new draft there would leave two `RASCUNHO` orders once the blocked one is edited back to `RASCUNHO` (PM review of PR #29, 2026-12-01).
- Reason: the blocked order is a submission attempt with its own history; it stays editable through `PUT`, which brings it back to `RASCUNHO`. Reusing it from `POST` would silently change its status without the user touching its items.

### Item changes stay accepted when the client stopped being `ATIVO`

- `PUT` does not check the client's status. A draft opened while the client was `ATIVO` still accepts items after a sync turns the client `BLOQUEADO` or `INATIVO`.
- Reason: the PRD says "a client that stopped being active after the draft was created is blocked when the salesperson tries to send (US-006)". Blocking the order therefore belongs to the credit check (BACK-07), when the salesperson sends it, where the client's status and credit are checked together. Checking here too would make the draft impossible to fix or inspect, and would split the rule between two tasks.

### Status changes and history

- `historico` is listed newest first, ordered by `em` descending, because FRONT-06 shows the order timeline in that order. The screen then needs no sorting of its own.
- Creating a draft records a history entry from `null` to `RASCUNHO` by the user. A `PUT` on a `BLOQUEADO_POR_CREDITO` order sets `RASCUNHO` and records an entry from `BLOQUEADO_POR_CREDITO` to `RASCUNHO`. This transition is not written in RN-12; the PM approved it on 2026-11-30 (task BACK-06, "Decisões da PM"). A `PUT` on a `RASCUNHO` order records nothing. `motivo` stays `null` in both.
- Statuses other than `RASCUNHO` and `BLOQUEADO_POR_CREDITO` answer `409`, including `ERRO_DE_ENVIO`: an order that may already exist in the ERP is resent with the same submission key (RN-07), so its items must not change.

### Reading an order

- Items come back in the order the user entered them: each product at the position where it first appeared in the request that set the items, with repeated products summed into that first line. The "done when" of FRONT-04 asks for the draft to look the same when it is reopened, so the order must follow the user, not the catalog (developer decision, 2026-11-30).
- A new additive migration, `20261130120000_add_item_position`, adds `ItemPedido.posicao Int NOT NULL DEFAULT 0`; `PUT` writes it from the service's line order and `GET` sorts by it. Lines written before the column existed all hold 0 and fall back to product description and ERP code.
- Alternative rejected: sorting by product description. It was the first version, without a migration, but a reopened draft did not match what the user entered.
- `vendedor.nome` is the name of the active user with role `VENDEDOR` and the client's salesperson code, or `null`, as the task describes.

### Order number

- A new additive migration adds `Pedido.numero Int @unique @default(autoincrement())`. Existing rows (none in production) get numbers from the sequence. `20261124000000_init` is not edited.

### Portfolio, credit, and products

- The portfolio comes from `clientPortfolioFilter(request.user)`; `null` answers `403`, as in BACK-05. The client is looked up with the filter in the query; an order is loaded with its client and checked with `canAccessClient`, and a refusal answers `404`.
- Roles are checked with `requireRole`: `GET /produtos`, `POST`, and `PUT` accept `VENDEDOR` and `GERENTE`; `GET /pedidos/{id}` accepts `VENDEDOR`, `GERENTE`, and `FINANCEIRO`.
- The credit position comes from `calcularLimiteDisponivel` with the client's limit and its local receivables, as in the client profile. `disponivelAposPedidoCentavos = limiteDisponivelCentavos − totalCentavos`, possibly negative.
- The product search escapes `%`, `_`, and `\` before the case-insensitive `contains`, as in BACK-05, and filters `ativo = true`. Order: description, then ERP code.

## Files compared with the task

Every file in the task BACK-06 list was delivered:

- `prisma/schema.prisma` [change]: `Pedido.numero` (and `ItemPedido.posicao`, below).
- `prisma/migrations/20261130000000_add_order_number/migration.sql` [create].
- `scripts/generate-openapi.ts` and `scripts/check-openapi.ts` [change]: both modules registered.
- `src/app/create-app.ts` [change]: routers at `/produtos` and `/pedidos`.
- `src/shared/credit/credit-position.schemas.ts` [create]: the `CreditPosition` schema, moved from `customers.schemas.ts` as the task asks.
- `src/modules/customers/customers.schemas.ts` [change]: imports the shared schema.
- `src/modules/products/` and `src/modules/orders/` [create]: `openapi`, `repository`, `router`, `schemas`, `service`, `test`, `router.test`, and `integration.test` of each module.
- `openapi.json` [change]: regenerated.
- `openspec/changes/add-order-assembly/` [create].

Beyond the task's list, and why:

- `products.openapi.test.ts` and `orders.openapi.test.ts`: the contract was published on `feat/orderContract` before the implementation, so the screens could start from it; these tests pin its routes, responses, components, and problem codes.
- `src/modules/orders/orders-test-doubles.ts`: the in-memory repository of the service tests (the database is an external dependency), as `sync-test-doubles.ts` in BACK-03.
- `src/shared/database/contains-ignoring-case.ts` (with its test) and the change in `src/modules/customers/customers.repository.ts`: the Refactor moved the `LIKE` escape that `customers` already had to `src/shared`, so `products` uses it instead of a copy; modules must not import each other.
- `prisma/migrations/20261130120000_add_item_position/migration.sql`: the line position, so a reopened draft keeps the user's order (FRONT-04).
- `src/shared/database/generated/`: the Prisma client regenerated from the schema by `pnpm db:generate`.

## Risks / Trade-offs

- [A product becomes inactive after it was added to a draft] → The draft keeps the line and its price until the next `PUT`, which answers `422` until the line is removed. What happens when the order is sent belongs to the credit check (BACK-07) and the submission to the ERP (BACK-08).
- [The table price changes after a line was added] → The line keeps the price of its last `PUT`. Whether sending refreshes prices is for the credit check (BACK-07) and the submission to the ERP (BACK-08) to decide.
- [Advisory lock keys collide] → The key is a hash of the client id and user id; a collision only makes two unrelated `POST`s wait for each other briefly.
- [A sales manager edits a salesperson's draft] → Allowed: the manager reaches every portfolio (BACK-01). The history records who changed the status.
- [`disponivelAposPedidoCentavos` subtracts `totalCentavos` in any status] → After an order is sent and becomes a receivable in the ERP, its amount is also in `emAbertoCentavos`, so it would be counted twice. Today no order leaves `RASCUNHO` or `BLOQUEADO_POR_CREDITO`, so this does not happen; BACK-07 and BACK-08 must compute it only in those two statuses (review of PR #29, 2026-11-30). The code and the contract do not change in this change.

## Migration Plan

- Deploy both migrations with the code. Both only add columns:
  - `20261130000000_add_order_number` adds `Pedido.numero` with a sequence default and a unique index; existing orders get numbers from the sequence;
  - `20261130120000_add_item_position` adds `ItemPedido.posicao` with default 0, so lines written before it hold 0 and are listed by product description.
- Rollback: revert the code; the `numero` and `posicao` columns can stay, since nothing else reads them.

## ADR

None expected. The locks are local to the `orders` module and follow the database-lock approach of ADR-0003; the shared schema move is a file move with no behavior change.
