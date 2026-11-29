# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the customer-search and customer-profile specs, and the design.
- [x] 1.2 Run `openspec validate add-customer-search-and-profile --strict`.
- [x] 1.3 Confirm with the project manager whether the administrator sees clients (confirmed on 27/11: no access), and update the design.

## 2. Contract

- [x] 2.1 Generate the module with `pnpm gen:module customers`.
- [x] 2.2 Write the request and response schemas in `customers.schemas.ts`: search query, client id, list page, list item, profile, credit position, overdue receivable, and data freshness.
- [x] 2.3 Register `GET /clientes` and `GET /clientes/{id}` in `customers.openapi.ts`, with the 200, 400, 401, 403, and 404 responses.
- [x] 2.4 Developer writes a test that the OpenAPI document contains both paths, and runs it.
- [x] 2.5 Regenerate `openapi.json` with `pnpm openapi:generate`, run `pnpm openapi:check`, and push the branch so FRONT-03 can use the contract.

## 3. Red

- [x] 3.1 Developer writes unit tests for `calcularLimiteDisponivel`: no receivables, open and overdue receivables, a paid receivable, a spreadsheet receivable, a receivable due today, and a negative result.
- [x] 3.2 Developer writes unit tests for the service with an in-memory repository: portfolio filter passed to the search, search term normalization (CNPJ with and without punctuation, at least 3 digits, digit-only terms), pagination, overdue list with days overdue, and 404 for a client outside the portfolio.
- [x] 3.3 Developer writes router tests: 401 without a session, 403 for the administrator and for a salesperson without a code, 400 for an invalid page, a long term, and a malformed id, and responses that match the schemas.
- [x] 3.4 Developer writes PostgreSQL integration tests with their own clients, users, receivables, and sync records: search by partial name, code, and CNPJ with and without punctuation; salesperson sees only V01 and gets 404 for a V02 client; manager and finance see both; 61 clients make two pages; credit position for a client without receivables, with receivables, with a paid receivable, and above the limit; last successful sync times.
- [x] 3.5 Run the tests and confirm that they fail for the expected reason.

## 4. Green

- [x] 4.1 Implement `calcularLimiteDisponivel` in `src/shared/credit/available-credit.ts`.
- [x] 4.2 Implement `customers.repository.ts`: search with the portfolio filter, count, profile by id and portfolio, unpaid ERP receivables per client, salesperson names, and the last successful sync times.
- [x] 4.3 Implement `customers.service.ts` with the clock injected and today's date in America/Recife.
- [x] 4.4 Implement `customers.router.ts` with the session middleware, the portfolio filter, request validation, and response parsing.
- [x] 4.5 Register the router at `/clientes` in `src/app/create-app.ts`.
- [x] 4.6 Regenerate `openapi.json` and run the tests until they pass.

## 5. Refactor

- [x] 5.1 Review names, duplication, and logs, keeping search terms, CNPJs, and client data out of every log line.
- [x] 5.2 Run the tests again after refactoring.

## 6. Consolidation

- [x] 6.1 Write `docs/changes/add-customer-search-and-profile.md` using `docs/templates/change.md`, and evaluate whether an ADR is needed.
- [x] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`.
- [x] 6.3 Run `openspec validate add-customer-search-and-profile --strict`.
- [x] 6.4 After BACK-03 and BACK-04 are reviewed, merge their branches, run the sync against the ERP, and check the profile of real clients (limit, open, and overdue amounts).
- [x] 6.5 Open the pull request to `develop`, with `feat/titlesSync` (BACK-04, which already contains BACK-01 and BACK-03) merged into the branch, noting the dependency on BACK-01, BACK-03, and BACK-04 and the project manager's confirmation that the administrator has no access to clients.

## 7. Review fixes

- [x] 7.1 Record only the request path in the request log, without the query string, with a test.
- [x] 7.2 Test the profile with successful receivables syncs.
- [x] 7.3 Escape `%`, `_`, and `\` in the search term, with an integration test.
- [x] 7.4 Reject pages above 10000 with 400 and regenerate `openapi.json`.
- [x] 7.5 Record the salesperson-name risk in `design.md`; the project manager decided to keep the name, since the ERP has no salesperson code.
- [x] 7.6 Point the pull request to `develop`, as the project manager confirmed.
- [ ] 7.7 Count a `PARCIAL` run as complete in the profile's sync times, as the sync status does, with an integration test.
- [ ] 7.8 Give the salesperson name only from active users, as the project manager decided on 29/11, with an integration test.
- [ ] 7.9 Order overdue receivables with the same due date by number and installment, with a unit test.
- [ ] 7.10 Filter `origem = ERP` in the unpaid receivables query, and read the sync times in parallel with the client lookup in the profile.
