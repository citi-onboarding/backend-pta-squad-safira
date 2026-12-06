# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the order-list spec, and the design for BACK-10 (contract first, query without page size, `vendedor` from a salesperson answered with 403, newest first with ties by id, page of 25, `Order` field names, 400, 401, and 403 with a description only).
- [x] 1.2 Run `openspec validate --all --strict`.

## 2. Contract (first pull request)

- [x] 2.1 Write `orderListQuerySchema`, `orderListItemSchema`, and `orderPageSchema` in `orders.schemas.ts`, sharing the salesperson shape with `Order` without changing its published schema.
- [x] 2.2 Register `GET /pedidos` in `orders.openapi.ts` with 200, 400, 401, and 403, the errors with a description only.
- [x] 2.3 Developer writes contract tests: the path, its query parameters and responses, the page size and item fields, and the `OrderPage` example parsed by its Zod schema.
- [x] 2.4 Align the contract to the DocuData card: `cliente`, `clienteId`, `vendedor` (403 for a salesperson), scope including the manager's orders, `criadoPor` in `OrderListItem`, `GET /pedidos/vendedores`, and the description of `CustomerProfile.ultimoPedidoEm`.
- [ ] 2.5 Regenerate `openapi.json` with `pnpm openapi:generate`, run `pnpm format:check`, `pnpm verify`, and `pnpm build`, and open the contract pull request to `develop`.

## 3. Red

- [ ] 3.1 Developer writes unit tests for the service with an in-memory repository: portfolio by role (including the manager's orders for a salesperson's clients), `vendedor` rejected for a salesperson, `clienteId`, `%` and `_` as ordinary characters, combined filters, order with ties, paging, and the salesperson name or null.
- [ ] 3.2 Developer writes router tests: 401, 403 for the administrator, a salesperson without a code, and a salesperson who sends `vendedor`, `GET /pedidos/vendedores` with 200, 401, and 403, 400 for an invalid status, page, length, or unknown parameter, all with Problem Details, and responses that match `OrderPage`.
- [ ] 3.3 Developer writes PostgreSQL integration tests: search by name, ERP code, and CNPJ with punctuation, status filter, portfolio, order, and paging.
- [ ] 3.4 Run the tests and confirm that they fail for the expected reason.

## 4. Green

- [ ] 4.1 Implement the list query in `orders.repository.ts` with the order and the page in the database.
- [ ] 4.2 Implement the list in `orders.service.ts` with the portfolio decided from the session.
- [ ] 4.3 Add `GET /` and `GET /vendedores` (before `GET /:id`) to `orders.router.ts` with request validation and response parsing.
- [ ] 4.4 Fill `ultimoPedidoEm` in the client profile with the latest `Titulo.emissao` (RN-17).
- [ ] 4.5 Run the tests until they pass.

## 5. Refactor

- [ ] 5.1 Review names, duplication, and logs (no search term in logs).
- [ ] 5.2 Run the tests again after refactoring.

## 6. Consolidation

- [ ] 6.0 Archive `add-authentication-and-users`.
- [ ] 6.1 Write `docs/changes/add-order-list.md` with `docs/templates/change.md` and evaluate whether an ADR is needed.
- [ ] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`, and `openspec validate --all --strict`.

## 7. Contract — PM review corrections (PR #41, 2026-12-05)

- [x] 7.1 develop merged after #37 and #40: the conflicts in `orders.schemas.ts` and `orders.openapi.test.ts` kept both sides, and `openapi.json` was regenerated.
- [x] 7.2 Red: `pnpm exec vitest run src/modules/orders/orders.openapi.test.ts` reported 1 failed and 52 passed (53). The `vendedor` example was "V01", and the description called it a salesperson code. It did not say that the value must be URL-encoded or that an empty value from a salesperson counts as omitted. `OrderSalespeople` gave neither its order nor whether codes are unique.
- [x] 7.3 Green: the examples use ERP names ("Patrícia Lins", "Juliana Freitas"), the `vendedor` description says it is the salesperson's name in the ERP, sent URL-encoded, with 403 only for a non-empty value from a salesperson, `OrderSalespeople` says one entry per codigoVendedor ordered by codigoVendedor, and the portfolio description is one constant instead of three copies. `openapi.json` regenerated; the same command reported 53 passed. The spec scenarios use ERP names, and a new scenario covers an empty `vendedor` from a salesperson.
- [x] 7.4 Review before commit (citi-review-change): the requirement text, the 403 description of `GET /pedidos`, and the proposal now say "non-empty" too; the `/pedidos/vendedores` requirement states one entry per codigoVendedor, ordered by it; the `CustomerSummary` example uses the ERP name instead of "V01".
