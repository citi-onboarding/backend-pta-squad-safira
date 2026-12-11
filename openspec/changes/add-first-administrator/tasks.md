# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, design, and `ADDED` delta for `user-management`, including the occupant rule decided without PM consultation and its relation to existing user requirements.
- [x] 1.2 Run `pnpm spec:validate` and `pnpm format:check`.

## 2. Contract (first pull request)

- [x] 2.1 Red. Write `users.openapi.test.ts`, using the contracts and dashboard OpenAPI tests as references. Assert the list operation, its authorization responses and example, `UserProblem` on each coded response, both 400 forms, and schema-valid examples. Run the test and record the expected contract failures.
- [x] 2.2 Green. Add `ErpSalesperson`, `erpSalespeopleSchema`, the user code tuple and type URI map, and the error schemas in `users.schemas.ts`. Publish the list and error responses in `users.openapi.ts`, regenerate `openapi.json` with `pnpm openapi:generate`, and rerun the contract tests. Keep the existing create validation guard until the service check ships with PR 2.
- [x] 2.3 Run `pnpm format:check` and `pnpm verify` on `feat/firstAdministrator`. Finish the contract PR against `develop` so FRONT-12 can build mocks.

## 3. Red (stacked implementation pull request)

- [x] 3.1 Create `feat/firstAdministratorImpl` from `feat/firstAdministrator` and use the contract branch as the initial implementation PR base.
- [x] 3.2 Extend `users.test.ts` for the missing-code create guard before any repository call and for Portuguese sorting of accented ERP names.
- [x] 3.3 Extend `users.router.test.ts` for the five status, type, and code combinations, the coded 400 on salesperson creation, the existing uncoded validation 400, and 200, 401, and 403 on the list. Update the old create-without-code test to expect the service error.
- [x] 3.4 Extend `users.integration.test.ts` for distinct ordered ERP names, linked and free names, inactive and former-salesperson occupants, the occupied-name conflict, and coded conflicts when requests race for an email or salesperson name.
- [x] 3.5 Add administrator command tests under the existing integration runner's `src/` scope. Use PostgreSQL with migrations applied and synthetic fixtures. Cover a fresh database, trimmed inputs, password verification, an existing active administrator with the exact refusal and preserved credentials, only inactive administrators, duplicate emails including a uniqueness race, concurrent bootstrap, missing variables, and invalid account details. Run the real script in a child process for exit-code and stdout/stderr coverage.
- [x] 3.6 Run the focused service, router, and PostgreSQL checks and record the failures that demonstrate the missing implementation.

## 4. Green

- [x] 4.1 Implement the ERP salesperson lookup in the users repository and service and expose the administrator-only route before the parameterized routes. Validate the response with `erpSalespeopleSchema`.
- [x] 4.2 Move the required-code rule from the create schema to the service and map the five business errors to coded Problem Details in the router. Keep the existing validation response shape and preserve the coded uniqueness conflicts on race paths.
- [x] 4.3 Implement the first-administrator command with validated environment variables, direct Prisma initialization, a concurrency-safe transaction, shared password hashing, and safe Portuguese output. Add the package script and Docker README instructions.
- [x] 4.4 Rerun the focused contract, service, router, and PostgreSQL integration tests until they pass.

## 5. Refactor

- [x] 5.1 Review shared validation, module boundaries, names, and error handling against the delta, preserving the behavior established in Green.
- [x] 5.2 Rerun the targeted tests and the verification gates from the prior phases.

## 6. Consolidation

- [x] 6.1 Write `docs/changes/add-first-administrator.md` with the change template, update the change index, and evaluate the ADR criteria.
- [x] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`. Record the results and mark completed tasks.
- [x] 6.3 Verify the command manually in the migration image on a migration-only database. Sign in with the new administrator and rerun the command to confirm the refusal. After a full ERP sync, verify that the list shows the expected occupant when a salesperson is linked.
- [ ] 6.4 Retarget the implementation PR to `develop` and update the branch after the contract merges. Run the final `citi-code-review` and `/review`. Have Luana review first and the PM review after peer approval. Include the FRONT-12 and QA-01 handoff in English at the end of the PR description.

## Review fixes (#57)

- [x] SDD: spec and design updated
- [x] Red: contract tests for `papel` in `usuario`, `codigoVendedor` min(1) in `ErpSalesperson`, `USER_PROBLEM_STATUS` consistency (example, description and test use the map), `UserBadRequest` `$ref`, and 409 example detail
- [x] Green: schemas, OpenAPI registration and regenerated `openapi.json`
- [x] Consolidation: gates on the new head, PR description updated, handoff for FRONT-12

## Review fixes (#59)

- [x] SDD: design updated for the #59 review
- [x] Red: test `papel` in the ERP salespeople list and verify that blank names are excluded when clients have `vendedor` values `""` and `"  "`. Check problem response status and type against `USER_PROBLEM_STATUS` for every code. Test that POST and PATCH with `codigoVendedor` set to `""` or `"  "` return 400 `VENDEDOR_SEM_CODIGO` when the user would be a salesperson without a code.
- [x] Green and refactor: select `papel` and filter out blank ERP names in the repository, normalize blank `codigoVendedor` values to `null` in the create and update schemas, and read status and type from `USER_PROBLEM_STATUS` in the router.
- [x] Manual test with the seed: run a complete ERP sync and verify that Patrícia Lins is shown as linked.
- [x] Consolidation: document hosted environments in the README and record the review fixes, manual check, gates, and handoff for the PM and QA-01 in the `docs/changes` summary.
