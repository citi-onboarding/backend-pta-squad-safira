# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the design with the provisional decisions, and the specs of `access-control` and `vacation-substitutes`.
- [x] 1.2 Run `pnpm spec:validate`.

## 2. Contract (first pull request)

- [x] 2.1 Red: developer writes contract tests for the four substitution operations, their schemas and problem codes, and `GET /auth/me`; run them and see them fail.
- [x] 2.2 Green: write the Zod schemas and the OpenAPI registration, and regenerate `openapi.json`. No migration and no route.
- [x] 2.3 Refactor and run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`. 2026-12-10: all passed; `pnpm verify` and `pnpm test:coverage` 1739 unit tests, `pnpm test:integration` 17 files and 232 tests.

## 3. Red (second pull request)

- [x] 3.1 Developer writes tests of the portfolio list in `require-role.test.ts`.
- [x] 3.2 Developer writes service and router tests of the substitutions module.
- [x] 3.3 Developer writes tests with a two-code portfolio for customers, orders, churn risk, and `GET /auth/me`.
- [x] 3.4 Developer writes PostgreSQL integration tests: first and last day, day before and after, ended, concurrent overlap, order of the substitute, migration.
- [x] 3.5 Run the tests and confirm that they fail for the expected reason.

## 4. Green

- [x] 4.1 Add the `Substituicao` model and its additive migration.
- [x] 4.2 Carry the list of codes in the session and apply it in every portfolio filter.
- [x] 4.3 Implement the substitutions module and register it.
- [x] 4.4 Return `substituicoesEmVigor` in `GET /auth/me`.

## 5. Refactor

- [x] 5.1 Review names, duplication, and logs, and run the tests again.

## 6. Consolidation

- [x] 6.1 Write `docs/changes/add-vacation-substitute.md` and evaluate whether an ADR is needed.
- [x] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, `pnpm build`, and `openspec validate --all --strict`. 2026-12-10: all passed; `pnpm verify` and `pnpm test:coverage` 1805 unit tests, `pnpm test:integration` 18 files and 247 tests at `c43481b`. `pnpm test:container` also passed.

## 7. Substitutions without effect

- [x] 7.1 Update the spec and decision 7 of the design.
- [x] 7.2 Red: unit and PostgreSQL tests of `SEM_EFEITO` and `motivoSemEfeito`; run them and see them fail.
- [x] 7.3 Green: share the coverage rule between the session and the list, and regenerate `openapi.json`.
- [x] 7.4 Refactor, update `docs/changes/add-vacation-substitute.md`, and run the gates.
- [x] 7.5 PM review, 11/12: `VENDEDOR_NAO_E_VENDEDOR` comes before `VENDEDOR_SEM_CODIGO`. The database refuses a salesperson without a code, so the covered user only loses the code by also leaving the role, and the manager must read that cause. Spec, design, and tests first (Red: the rule, the OpenAPI order, and the PostgreSQL case fail); Green: the order in `coverage.ts` and `openapi.json` regenerated.
