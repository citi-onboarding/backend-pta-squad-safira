## 1. SDD

- [x] 1.1 Write the proposal, the `user-management` delta spec, and this design from the BACK-05 review (pull request #19) and the squad manager's decision.
- [x] 1.2 Run `openspec validate link-salesperson-to-erp-name --strict`.

## 2. Red

- [x] 2.1 Developer writes the failing tests: service (unknown name on create and on update answers the new error and writes nothing; an unchanged stored code is not checked; a user without a code is not checked), router (422 on `POST /users` and `PATCH /users/{id}`), PostgreSQL (422 for a name no client has, 201 for a client's salesperson), and seed (the seeded salesperson's code is the seeded clients' salesperson).
- [x] 2.2 Run the tests and confirm they fail for the expected reason: unit, 2 failed (an unknown name was accepted; the router file fails to load without `UnknownSalespersonError`); PostgreSQL, the route answered 201 instead of 422, and the seeded salesperson code was `V01` instead of `Patrícia Lins`.

## 3. Green

- [x] 3.1 Add `hasClientsOfSalesperson` to the users repository, the unknown-salesperson error to the service, and the 422 mapping to the router.
- [x] 3.2 Document the 422 answers in `users.openapi.ts` and regenerate `openapi.json`.
- [x] 3.3 Use `Patrícia Lins` in the seed.

## 4. Refactor

- [x] 4.1 Remove duplication without changing behavior and keep every test green. No production refactor was needed.

## 5. Consolidation

- [x] 5.1 Write `docs/changes/link-salesperson-to-erp-name.md` from the template.
- [x] 5.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`.
