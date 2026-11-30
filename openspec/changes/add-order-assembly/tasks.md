# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the product-search and order-assembly specs, and the design.
- [x] 1.2 Run `openspec validate add-order-assembly --strict`. 2026-11-30: valid.

## 2. Contract (branch `feat/orderContract`)

- [x] 2.1 Generate the modules with `pnpm gen:module products` and `pnpm gen:module orders`, and import `z` from `src/shared/http/openapi-zod.ts`. The generated empty service classes were removed, because lint refuses empty classes; the services are written in the Green phase.
- [x] 2.2 Move `creditPositionSchema` to `src/shared/credit/credit-position.schemas.ts` and import it in `customers` and `orders`, keeping one `CreditPosition` component.
- [x] 2.3 Write the schemas: product search query, product page, order id, open-draft body, order, and set-items body (shape only).
- [x] 2.4 Register the four routes in `products.openapi.ts` and `orders.openapi.ts`, with the 200/201, 400, 401, 403, 404, 409, and 422 responses that apply.
- [x] 2.5 Developer writes tests that the OpenAPI document contains the four routes, their responses, and the shared components, and runs them.
- [x] 2.6 Register both modules in `scripts/generate-openapi.ts` and `scripts/check-openapi.ts`, run `pnpm openapi:generate` and `pnpm verify`. 2026-11-30: `pnpm verify` passed (52 files, 671 tests, 2 todo; spec, OpenAPI, and skills checks clean).

- [x] 2.7 Add the problem codes of the order rules: `OrderProblem` schema for the `409` and `422` answers, `type` URIs, contract tests, and `openapi.json` regenerated. 2026-11-30: `pnpm format:check` passed; `pnpm verify` passed (52 files, 673 tests, 2 todo; spec, OpenAPI, and skills checks clean).
- [x] 2.8 Add `PRODUTO_NAO_ENCONTRADO` (422, `product-not-found`, with `produtoId`) for a product id that matches no product, separate from `PRODUTO_INATIVO`: enum, spec scenario, design, contract test, and `openapi.json` regenerated. 2026-11-30: `pnpm format:check` passed; `pnpm verify` passed (52 files, 673 tests, 2 todo; spec, OpenAPI, and skills checks clean).
- [x] 2.9 List the order history newest first (FRONT-06 timeline) in the schema description, the spec, and the design, with a contract test, and cite US-006 in the decision on clients that stopped being `ATIVO`. `openapi.json` regenerated. 2026-11-30: `pnpm format:check` passed; `pnpm verify` passed (52 files, 674 tests, 2 todo; spec, OpenAPI, and skills checks clean).
- [x] 2.10 Add `VALOR_ACIMA_DO_PERMITIDO` (422, `amount-too-large`) for a subtotal or total above 2147483647 cents, the limit of the `Int` columns (DATA-01): enum, `422` description of `PUT`, spec scenario "Total above the database limit", design, contract tests, and `openapi.json` regenerated. 2026-11-30: `pnpm format:check` passed; `pnpm verify` passed (52 files, 675 tests, 2 todo; spec, OpenAPI, and skills checks clean).

## 3. Migration (branch `feat/orderAssembly`)

- [x] 3.1 Add a new migration with `Pedido.numero Int @unique @default(autoincrement())`, without editing `20261124000000_init`. Done in `20261130000000_add_order_number` (`SERIAL` column and unique index); applied by the integration tests through `prisma migrate deploy`.

## 4. Red

- [x] 4.1 Developer writes service unit tests: repeated products summed; 51st line → 422; quantity 0, 1.5, and 10000 → 422; inactive product → 422 `PRODUTO_INATIVO`; unknown product → 422 `PRODUTO_NAO_ENCONTRADO`; server price, ignoring a price in the body; `PUT` in `ENVIANDO`, `ENVIADO_AO_ERP`, and the other closed statuses → 409; `PUT` in `BLOQUEADO_POR_CREDITO` → `RASCUNHO` with a history entry; `POST` creates with a history entry from `null` to `RASCUNHO`; `POST` reuses the `RASCUNHO` of the same client and user (200); `POST` with only a `BLOQUEADO_POR_CREDITO` order creates another draft; `BLOQUEADO`/`INATIVO` client → 422 with `codigo` `CLIENTE_BLOQUEADO`/`CLIENTE_INATIVO`; each rule and status error with its `codigo` (and `produtoId` on line errors); `PUT` with a client `BLOQUEADO` after the draft is accepted; `disponivelAposPedidoCentavos`; history newest first.
- [x] 4.2 Developer writes router tests: 401 without a session; `GET /produtos` 403 for finance and administrator; `POST` and `PUT` 403 for finance and administrator; `GET /pedidos/{id}` 403 only for the administrator; 404 for a client or order outside the salesperson's portfolio; malformed body → 400.
- [x] 4.3 Developer writes PostgreSQL integration tests: the search returns only active products and treats `%` and `_` as plain characters; the "done when" flow (Patrícia, C9001, P9001 and P9002, reopen and see items and total; C9002 → 422 with `CLIENTE_BLOQUEADO`); two concurrent `POST`s leave one draft; two concurrent `PUT`s leave one complete list.
- [x] 4.4 Run the tests and confirm that they fail for the expected reason. 2026-11-30: with `Not implemented` skeletons for the services and repositories and routers without routes, typecheck and lint pass and the tests fail on assertions: unit and router tests 82 failed, 14 passed (6 OpenAPI contract tests from the contract branch, 2 product contract tests, and 4 401 tests, because the skeleton routers already use the BACK-01 session middleware; the PUT 404 test passed by accident and now also checks the detail); integration 14 failed, 1 passed (the sequential number test, with no orders yet; it now requires orders). Every failure is `Not implemented`, an `OrderRuleError`/`OrderNotFoundError` expectation, or 404 from the routes that do not exist yet. The new migration applied with `prisma migrate deploy`.

## 5. Green

- [x] 5.1 Implement the products repository, service, and router.
- [x] 5.2 Implement the orders repository (advisory lock on `POST`, `SELECT ... FOR UPDATE` on `PUT`), service, and router.
- [x] 5.3 Register both routers in `src/app/create-app.ts`.
- [x] 5.4 Run the tests until they pass. 2026-11-30: typecheck and lint clean; unit and router tests of both modules 96 passed (6 files); integration 15 passed (2 files), including the concurrent `POST`s and `PUT`s and the "done when" flow.

## 6. Refactor

- [x] 6.1 Review names, duplication, and logs, keeping items, prices, and client data out of every log line. 2026-11-30: the `LIKE` escape that `customers` and `products` repeated moved to `src/shared/database/contains-ignoring-case.ts`, with its own tests; the new code writes no log line.
- [x] 6.2 Run the tests again. 2026-11-30: typecheck and lint clean; unit and router tests of `src/shared/database`, `customers`, `orders`, and `products` 134 passed (11 files); integration of the three modules 38 passed (3 files).

## 7. Consolidation

- [x] 7.1 Add the "Files compared with the task" section to the design.
- [x] 7.2 Write `docs/changes/add-order-assembly.md` using `docs/templates/change.md`, citing the test of each checklist item, and evaluate whether an ADR is needed.
- [x] 7.3 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`, and record the results with the date. 2026-11-30: `pnpm format:check` passed; `pnpm verify` passed (57 files, 765 tests); `pnpm test:coverage` passed (765 tests; `src/shared` 99.28% statements, 95.23% branches); `pnpm test:integration` passed (7 files, 75 tests); `pnpm build` passed; `pnpm test:container` passed, because the change has a migration (both migrations applied).
- [x] 7.4 Run `openspec validate add-order-assembly --strict`.

## 8. Amount above the database limit

- [x] 8.1 Developer writes unit tests for `VALOR_ACIMA_DO_PERMITIDO`: a line whose subtotal passes 2147483647 cents (9999 × 300000) answers with the line's `produtoId`; a total that passes it (50 lines of 9999 × 4750) answers without `produtoId`; the items do not change. Developer writes an integration test with 50 active products at 4750 cents created in the test: 422, not 500. 2026-11-30 Red: unit 2 failed, 41 passed (no error thrown); integration 1 failed with "expected 422, got 500", the database overflow.
- [x] 8.2 Check every subtotal and the total against 2147483647 cents in the service, after the lines are built and before `replaceItems`. 2026-11-30 Green: orders unit and router tests 86 passed; orders integration 10 passed, the 50-line order answers 422 `VALOR_ACIMA_DO_PERMITIDO` without `produtoId`. Refactor: no structural change needed.
- [x] 8.3 Gates, 2026-11-30: `pnpm format:check` passed; `pnpm verify` passed (57 files, 768 tests); `pnpm test:coverage` passed (768 tests; `src/shared` 99.28% statements, 95.23% branches); `pnpm test:integration` passed (7 files, 76 tests); `pnpm build` passed.

## 9. Line order and the task file list

- [x] 9.1 Add `ItemPedido.posicao Int NOT NULL DEFAULT 0` in the new migration `20261130120000_add_item_position`, without editing the earlier ones.
- [x] 9.2 Developer writes the tests for the line order: a unit test (P9002, P9001, P9002 → P9002 summed, then P9001) and an integration test (P9002 before P9001 comes back in that order after reopening). 2026-11-30 Red: the integration test failed (lines came back by product description); the unit test already passed, because the service always built the lines in first-appearance order and the in-memory repository keeps it; the order was lost only in the database.
- [x] 9.3 Write `posicao` from the service line order and read the items by it. 2026-11-30 Green: orders unit and router tests 88 passed; orders integration 11 passed. Refactor: no structural change needed.
- [x] 9.4 Rewrite "Files compared with the task" with the BACK-06 file list (all delivered) and the files beyond it, with their reasons.
- [x] 9.5 Gates, 2026-11-30: `pnpm format:check` passed; `pnpm verify` passed (57 files, 770 tests); `pnpm test:coverage` passed (770 tests; `src/shared` 99.28% statements, 95.23% branches, 98.73% functions, 99.62% lines); `pnpm test:integration` passed (7 files, 77 tests); `pnpm build` passed; `pnpm test:container` passed ("Production container smoke test passed.", the three migrations applied, including `20261130120000_add_item_position`).
