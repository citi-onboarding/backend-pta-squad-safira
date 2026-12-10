# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the design with the provisional decisions, and the specs of `access-control` and `vacation-substitutes`.
- [x] 1.2 Run `pnpm spec:validate`.

## 2. Contract (first pull request)

- [x] 2.1 Red: developer writes contract tests for the four substitution operations, their schemas and problem codes, and `GET /auth/me`; run them and see them fail.
- [x] 2.2 Green: write the Zod schemas and the OpenAPI registration, and regenerate `openapi.json`. No migration and no route.
- [x] 2.3 Refactor and run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`. 2026-12-10: all passed; `pnpm verify` and `pnpm test:coverage` 1739 unit tests, `pnpm test:integration` 17 files and 232 tests.

## 3. Red (second pull request)

- [ ] 3.1 Developer writes tests of the portfolio list in `require-role.test.ts`.
- [ ] 3.2 Developer writes service and router tests of the substitutions module.
- [ ] 3.3 Developer writes tests with a two-code portfolio for customers, orders, churn risk, and `GET /auth/me`.
- [ ] 3.4 Developer writes PostgreSQL integration tests: first and last day, day before and after, ended, concurrent overlap, order of the substitute, migration.
- [ ] 3.5 Run the tests and confirm that they fail for the expected reason.

## 4. Green

- [ ] 4.1 Add the `Substituicao` model and its additive migration.
- [ ] 4.2 Carry the list of codes in the session and apply it in every portfolio filter.
- [ ] 4.3 Implement the substitutions module and register it.
- [ ] 4.4 Return `substituicoesEmVigor` in `GET /auth/me`.

## 5. Refactor

- [ ] 5.1 Review names, duplication, and logs, and run the tests again.

## 6. Consolidation

- [ ] 6.1 Write `docs/changes/add-vacation-substitute.md` and evaluate whether an ADR is needed.
- [ ] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, `pnpm build`, and `openspec validate --all --strict`.
