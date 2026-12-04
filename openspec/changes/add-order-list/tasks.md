# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the order-list spec, and the design for BACK-10 (contract first, query without page size, `codigoVendedor` ignored for a salesperson, newest first with ties by id, page of 25, `Order` field names, 400, 401, and 403 with a description only).
- [x] 1.2 Run `openspec validate --all --strict`.

## 2. Contract (first pull request)

- [x] 2.1 Write `orderListQuerySchema`, `orderListItemSchema`, and `orderPageSchema` in `orders.schemas.ts`, sharing the salesperson shape with `Order` without changing its published schema.
- [x] 2.2 Register `GET /pedidos` in `orders.openapi.ts` with 200, 400, 401, and 403, the errors with a description only.
- [x] 2.3 Developer writes contract tests: the path, its query parameters and responses, the page size and item fields, and the `OrderPage` example parsed by its Zod schema.
- [ ] 2.4 Regenerate `openapi.json` with `pnpm openapi:generate`, run `pnpm format:check`, `pnpm verify`, and `pnpm build`, and open the contract pull request to `develop`.

## 3. Red

- [ ] 3.1 Developer writes unit tests for the service with an in-memory repository: portfolio by role, `codigoVendedor` ignored for a salesperson, combined filters, order with ties, paging, and the salesperson name or null.
- [ ] 3.2 Developer writes router tests: 401, 403 for the administrator and a salesperson without a code, 400 for an invalid status, page, length, or unknown parameter, all with Problem Details, and responses that match `OrderPage`.
- [ ] 3.3 Developer writes PostgreSQL integration tests: search by name, ERP code, and CNPJ with punctuation, status filter, portfolio, order, and paging.
- [ ] 3.4 Run the tests and confirm that they fail for the expected reason.

## 4. Green

- [ ] 4.1 Implement the list query in `orders.repository.ts` with the order and the page in the database.
- [ ] 4.2 Implement the list in `orders.service.ts` with the portfolio decided from the session.
- [ ] 4.3 Add `GET /` to `orders.router.ts` with request validation and response parsing.
- [ ] 4.4 Run the tests until they pass.

## 5. Refactor

- [ ] 5.1 Review names, duplication, and logs (no search term in logs).
- [ ] 5.2 Run the tests again after refactoring.

## 6. Consolidation

- [ ] 6.1 Write `docs/changes/add-order-list.md` with `docs/templates/change.md` and evaluate whether an ADR is needed.
- [ ] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`, and `openspec validate --all --strict`.
