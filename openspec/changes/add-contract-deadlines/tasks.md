# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, design, and `ADDED` delta for the `contract-deadlines` capability.
- [x] 1.2 Run the strict OpenSpec validation.

## 2. Contract (first pull request)

- [x] 2.1 Red. The developer writes `contracts.openapi.test.ts` using `dashboard.openapi.test.ts` as the model. Cover the three operations, response codes, and examples against their runtime schemas. Run the test and confirm it fails because the contract is missing.
- [x] 2.2 Green. Scaffold with `pnpm gen:module contracts` and keep the contract files for the first PR. Add `contracts.schemas.ts` for the path, query, create body, list, and detail, and add `contracts.openapi.ts` with the three operations, documented errors, and synthetic examples.
- [x] 2.3 Import the registration in `scripts/generate-openapi.ts` and `scripts/check-openapi.ts`, regenerate `openapi.json` with `pnpm openapi:generate`, and rerun `contracts.openapi.test.ts`.
- [ ] 2.4 Run `pnpm format:check` and `pnpm verify`, including typecheck and strict OpenSpec validation. Finish the contract PR from `feat/contractDeadlines` to `develop` so FRONT-07 and FRONT-09 can use the contract.
- [x] 2.5 SDD. Update the OpenSpec artifacts for the PM's December 6 adjustments.
- [x] 2.6 Red. Write schema and OpenAPI tests for `temAditivo` in the list and `ContractCreateProblem` in the POST 409 and 422 responses. Run the tests and confirm they fail for the expected reasons.
- [x] 2.7 Green. Update `contracts.schemas.ts` and `contracts.openapi.ts`, regenerate `openapi.json` with `pnpm openapi:generate`, and rerun the schema and OpenAPI tests.

## 3. Red (stacked implementation pull request)

- [x] 3.1 Create `feat/contractDeadlinesImpl` from `feat/contractDeadlines` and use the contract branch as the initial implementation PR base.
- [x] 3.2 The developer writes `contracts.test.ts` for all four statuses, rule precedence, the 30- and 31-day boundaries, the deadline and term-end days and their following days, Recife near midnight UTC, the spike deadline, automatic renewal, ordering, filtering, and unfiltered summary counts.
- [x] 3.3 The developer writes `contracts.router.test.ts` for access, strict query and body validation, malformed and missing detail IDs, invalid term dates, absent client or document references, duplicate numbers, Problem Details, and success response shapes.
- [x] 3.4 The developer writes `contracts.integration.test.ts` with PostgreSQL for POST → GET list → GET detail, stored deadline, duplicate and concurrent contract numbers, and four relative-date seed contracts with idempotent reseeding.
- [x] 3.5 Run the new tests and confirm they fail for the expected reasons.
- [x] 3.6 Update the Red tests for the PM's December 6 adjustments (temAditivo in list items, problem codes on 409/422, seed contracts by client)

## 4. Green

- [x] 4.1 Use `git mv` to move `notice-deadline.ts` and its test from `src/modules/triage/` to `src/shared/contracts/`. Update the existing import in `scripts/agent-spike/grader.ts` and run the moved tests.
- [x] 4.2 Implement `contracts.repository.ts` for list, lookup, and creation, and `contracts.service.ts` for the injected Recife clock, status, filters, summary, and deadline persistence. Map a Prisma contract-number uniqueness violation to 409.
- [x] 4.3 Implement `contracts.router.ts` with manager-only access, request and response validation, and Problem Details. Mount it at `/contratos` in `src/app/create-app.ts`.
- [x] 4.4 Upsert the four synthetic contracts in `prisma/seed.ts` by `numero` using dates relative to the run date in Recife. Assign the `VENCIDO` contract to `C9001` as its only contract and the `EM_DIA`, `AVISAR`, and `PRAZO_DE_AVISO_VENCIDO` contracts to `C9002`.
- [x] 4.5 Run the service, router, OpenAPI, and PostgreSQL integration tests until they pass.

## 5. Refactor

- [x] 5.1 Review names, shared logic, module boundaries, and error handling while preserving the behavior specified by the delta.
- [x] 5.2 Rerun the targeted tests and the gates from the prior phases.

## 6. Consolidation

- [x] 6.1 Write `docs/changes/add-contract-deadlines.md` using `docs/templates/change.md` and update `docs/changes/README.md` according to the index instructions. Evaluate the ADR criteria for the shared helper move.
- [x] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`. Record the results and mark completed tasks.
- [x] 6.3 Verify against the seed that the manager sees all four statuses in deadline order and can save a contract with a calculated deadline. Verify that the salesperson receives 403.
- [ ] 6.4 Retarget the implementation PR to `develop` and update its branch after the contract PR merges. Run the final review (`/review`), with peer review before PM review, and include FRONT-07, FRONT-09, IA-04, S3T15 and BACK-12 in the handoff.

## 7. Review fixes

- [x] 7.1 SDD. Specify the minimum `inicio` date and its 400 field error, align the design, and run strict OpenSpec validation.
- [x] 7.2 Red. Add tests for `inicio` before and at the minimum date. Add PostgreSQL integration cases for both 422 reference problems and successful creation with an existing document. Confirm that the invalid start date test fails and the integration cases pass.
- [x] 7.3 Green. Enforce the minimum `inicio` date in the create schema, update the published POST 400 response, and rerun the focused tests.
- [x] 7.4 Rerun gates. Run formatting, verify, coverage, build, and PostgreSQL integration. Record the results in the change summary and review report.
- [x] 7.5 Cover the seed rerun on a later business date

## DistriLux answers of 2026-12-08 (PM)

- [x] Question 19: `antecedenciaAvisoDias` per contract, 30 by default and never shorter, in an additive migration; the notice status uses it instead of the fixed 30 days.
