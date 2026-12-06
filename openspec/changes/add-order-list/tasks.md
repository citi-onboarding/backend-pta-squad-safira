# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the order-list spec, and the design for BACK-10 (contract first, query without page size, `vendedor` from a salesperson answered with 403, newest first with ties by id, page of 25, `Order` field names, 400, 401, and 403 with a description only).
- [x] 1.2 Run `openspec validate --all --strict`.

## 2. Contract (first pull request)

- [x] 2.1 Write `orderListQuerySchema`, `orderListItemSchema`, and `orderPageSchema` in `orders.schemas.ts`, sharing the salesperson shape with `Order` without changing its published schema.
- [x] 2.2 Register `GET /pedidos` in `orders.openapi.ts` with 200, 400, 401, and 403, the errors with a description only.
- [x] 2.3 Developer writes contract tests: the path, its query parameters and responses, the page size and item fields, and the `OrderPage` example parsed by its Zod schema.
- [x] 2.4 Align the contract to the DocuData card: `cliente`, `clienteId`, `vendedor` (403 for a salesperson), scope including the manager's orders, `criadoPor` in `OrderListItem`, `GET /pedidos/vendedores`, and the description of `CustomerProfile.ultimoPedidoEm`.
- [x] 2.5 Regenerate `openapi.json` with `pnpm openapi:generate`, run `pnpm format:check`, `pnpm verify`, and `pnpm build`, and open the contract pull request to `develop`. Done in pull request #41 (contract, `feat/myOrders` to `develop`); marked on 2026-12-04.

## 3. Red

- [x] 3.1 Developer writes unit tests for the service with an in-memory repository: portfolio by role (including the manager's orders for a salesperson's clients), `vendedor` rejected for a salesperson, `clienteId`, `%` and `_` as ordinary characters, combined filters, order with ties, paging, and the salesperson name or null. 2026-12-04: `orders.test.ts` ("listing orders", "listing the salespeople of the order list filter") and `ultimoPedidoEm` in `customers.test.ts`.
- [x] 3.2 Developer writes router tests: 401, 403 for the administrator, a salesperson without a code, and a salesperson who sends `vendedor`, `GET /pedidos/vendedores` with 200, 401, and 403, 400 for an invalid status, page, length, or unknown parameter, all with Problem Details, and responses that match `OrderPage`.
- [x] 3.3 Developer writes PostgreSQL integration tests: search by name, ERP code, and CNPJ with punctuation, status filter, portfolio, order, and paging. 2026-12-04: `orders-list.integration.test.ts` and `ultimoPedidoEm` in `customers.integration.test.ts`.
- [x] 3.4 Run the tests and confirm that they fail for the expected reason. 2026-12-04: 41 unit and 21 integration tests fail because `listOrders`, `listSalespeople`, `OrderListForbiddenError`, the two routes, and `findLastReceivableIssueDate` do not exist yet.

## 4. Green

- [x] 4.1 Implement the list query in `orders.repository.ts` with the order and the page in the database. 2026-12-04: `listOrders`, `findSalespersonNames`, and `listSalespersonCodesWithOrders` (the portfolios that have orders, as the card asks).
- [x] 4.2 Implement the list in `orders.service.ts` with the portfolio decided from the session.
- [x] 4.3 Add `GET /` and `GET /vendedores` (before `GET /:id`) to `orders.router.ts` with request validation and response parsing.
- [x] 4.4 Fill `ultimoPedidoEm` in the client profile with the latest `Titulo.emissao` (RN-17).
- [x] 4.5 Run the tests until they pass. 2026-12-04: 1018 unit tests and the 44 integration tests of `orders-list` and `customers` pass. One red test changed a shared fixture in place; it now changes a copy.

## 5. Refactor

- [x] 5.1 Review names, duplication, and logs (no search term in logs). 2026-12-04: the CNPJ term rule, duplicated in the client search and the order list, moved to `src/shared/database/cnpj-search-digits.ts` with its own tests; the item mapping is shorter. No new log line; the request log keeps the path without the query string (`request-serializer.ts`), so the search term is not logged.
- [x] 5.2 Run the tests again after refactoring. 2026-12-04: `pnpm typecheck`, lint of the changed folders, and 1026 unit tests pass.

## 6. Consolidation

- [x] 6.0 Archive `add-authentication-and-users`. 2026-12-04: archived with Gabriel's confirmation as `openspec/changes/archive/2026-12-04-add-authentication-and-users/`; `openspec/specs/access-control/spec.md` created and 6 requirements added to `openspec/specs/user-management/spec.md`. Its one open task (confirm the open points with the project manager) stayed open in the archive. Summary in `docs/changes/add-authentication-and-users.md`.
- [x] 6.1 Write `docs/changes/add-order-list.md` with `docs/templates/change.md` and evaluate whether an ADR is needed. 2026-12-04: written; no ADR, the change follows the existing paged search and portfolio patterns.
- [x] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`, and `openspec validate --all --strict`. 2026-12-04, after the archive and the review tests: all passed. `pnpm verify`: 69 files, 1028 tests, architecture 3 tests, OpenSpec 18 of 18 valid, OpenAPI and skills checks clean. `pnpm test:coverage`: 1028 tests, `src/shared` at 99.01% statements and 95.18% branches. `pnpm test:integration` (Docker, PostgreSQL 17): 11 files, 127 tests. `pnpm build` passed.

## 7. Contract — PM review corrections (PR #41, 2026-12-05)

- [x] 7.1 develop merged after #37 and #40: the conflicts in `orders.schemas.ts` and `orders.openapi.test.ts` kept both sides, and `openapi.json` was regenerated.
- [x] 7.2 Red: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 1 failed and 52 passed (53). The `vendedor` example was "V01", and the description called it a salesperson code. It did not say that the value must be URL-encoded or that an empty value from a salesperson counts as omitted. `OrderSalespeople` gave neither its order nor whether codes are unique.
- [x] 7.3 Green: the examples use ERP names ("Patrícia Lins", "Juliana Freitas"), the `vendedor` description says it is the salesperson's name in the ERP, sent URL-encoded, with 403 only for a non-empty value from a salesperson, `OrderSalespeople` says one entry per codigoVendedor ordered by codigoVendedor, and the portfolio description is one constant instead of three copies. `openapi.json` regenerated; the same command reported 53 passed. The spec scenarios use ERP names, and a new scenario covers an empty `vendedor` from a salesperson.
- [x] 7.4 Review before commit (citi-review-change): the requirement text, the 403 description of `GET /pedidos`, and the proposal now say "non-empty" too; the `/pedidos/vendedores` requirement states one entry per codigoVendedor, ordered by it; the `CustomerSummary` example uses the ERP name instead of "V01".

## 8. Implementation — PM review (PR #42, 2026-12-05)

- [x] 8.1 `feat/myOrders` (#41, with develop after #37 and #40) merged into the implementation. The conflicts in `docs/changes/README.md`, `tasks.md`, `orders.router.test.ts`, and `orders.service.ts` were additive and kept both sides.
- [x] 8.2 The comment on the list query no longer claims one snapshot: the batch transaction runs under READ COMMITTED, so the count can differ by an order created between the two statements.
- [x] 8.3 Gates after the merge: `pnpm format:check`, `pnpm verify` (1148 unit tests), `pnpm test:coverage`, `pnpm test:integration` (11 files, 137 tests), and `pnpm build` passed.
