## 1. SDD — Branch and specification

- [x] 1.1 Refresh `origin/develop` and create `feat/documentTriage` from it.
- [x] 1.2 Follow the OpenSpec CLI instructions for each artifact. Write the proposal, design, specification scenarios, and implementation tasks. Record the decisions awaiting confirmation.
- [x] 1.3 Run strict OpenSpec validation for this change and the repository. `openspec validate add-document-triage --strict --no-interactive` passed. `openspec validate --all --strict --no-interactive` passed with 25 items and no failures.
- [x] 1.4 Review the artifacts with the requester. Before the affected Red phase, resolve each acceptance decision and update the OpenSpec scenarios. Resolve the unreadable message and exact Problem Details codes with the requester before publishing the contract.

## 2. Contract PR — Red, Green, and Refactor

- [x] 2.1 Red: Apply the contract decisions approved by the requester under the authority delegated by the PM. Write and run the narrow schema and OpenAPI tests for classification reason, `TriageResult`, multipart and binary PDF, and the five operations with their error responses.
  - Narrow check: `pnpm exec vitest run src/modules/triage/triage.schemas.test.ts -t "accepts a reason for pedido"` reported one assertion failure, `Missing triage schema: classificacaoComMotivoSchema`.
  - Contract check: `pnpm exec vitest run src/modules/triage/triage.schemas.test.ts src/modules/triage/triage.openapi.test.ts --pool=threads --maxWorkers=1` reported 32 new assertion failures and 34 passing existing tests. The expected failures report missing runtime schemas, the missing `TriageResult` component, and missing triage operations in `openapi.json`. On Windows, Vitest reported a Vite shutdown timeout after reporting both test results. Targeted TypeScript and ESLint checks passed.
  - Runner control: the existing `accepts a valid order proposal` test passed with exit code 0 and emitted the same shutdown warning. The hanging-process reporter listed file handles without stack traces.
- [x] 2.2 Green: With requester approval, implement the minimum schemas and OpenAPI registration, update both OpenAPI scripts, and regenerate `openapi.json`. Keep the first PR at the contract boundary, following the dashboard pattern.
  - Contract check: `pnpm exec vitest run src/modules/triage/triage.schemas.test.ts src/modules/triage/triage.openapi.test.ts --pool=threads --maxWorkers=1` passed all 67 tests in 2 files. Vitest reported the Windows Vite shutdown warning after the results and exited with code 0.
  - Spike compatibility: `node node_modules/vitest/vitest.mjs run src/modules/triage/triage-request.test.ts scripts/agent-spike --pool=threads --maxWorkers=1` passed all 143 tests in 11 files.
  - `pnpm openapi:generate`, `pnpm openapi:check`, and project TypeScript checking passed. The default Windows sandbox blocked the initial generator run at `tsx` user lookup. Both OpenAPI scripts completed with the required execution permission.
- [x] 2.3 Refactor: With requester approval, simplify schema reuse and documentation while preserving the published shapes. Rerun the narrow tests and the gates applicable to this PR.
  - Extracted the common result schema and the responses shared by triage operations addressed by document ID. The same contract test command passed all 67 tests. `pnpm openapi:check` passed, and `openapi.json` retained the Green SHA-256 hash `b1616c1031c2985a5fe4ed7028da7de4eb163ac4fb1ea417666f23e5febe039c`.
  - `pnpm format:check` and `pnpm verify` passed. Verify reported 1,325 unit tests in 77 files, three architecture tests, 25 strict OpenSpec validations, and passing typecheck, lint, OpenAPI, and skill checks.
  - `pnpm test:coverage` passed 1,325 tests. The configured coverage scope reported 99.07% statements, 95.5% branches, 98.98% functions, and 99.67% lines. `pnpm build` exited with code 0.
  - `pnpm test:integration` passed 155 tests in 13 files in 385.32 seconds on Windows with Docker 29.9.3. This is the existing integration suite. The triage route integration and container smoke test are scheduled for the implementation PR.
- [x] 2.4 Show git status and obtain separate authorization for commit, push, and PR creation. Opened [contract PR #58](https://github.com/citi-onboarding/backend-pta-squad-safira/pull/58) into `develop` with the OpenSpec and test evidence. Its English description records the standard 403, the state and error decisions, the BACK-11 precedent, and the classification schema compatibility decision.
- [x] 2.5 Address the PR #58 reviews by Safira and Gabriel. Record the decisions under "Review feedback on the contract PR" in the design, then update the specification scenarios.
  - Red: `pnpm exec vitest run src/modules/triage/triage.schemas.test.ts --pool=threads --maxWorkers=1` reported 8 expected failures and 55 passing tests. Each failure was `expected true to be false`: the schema accepted a pending or confirmed result without a classification, a partial classification after discard, a reason over 300 characters, and `CNPJ` or `INDICADO` without a customer. The tests now import the schemas directly and use a salesperson name for `codigoVendedor`.
  - Green: split `TriageResult` into three branches, tied `identificacao` to `cliente`, and limited `motivo` to 300 characters. The schema and OpenAPI tests passed all 78 tests. `pnpm openapi:generate` changed only the `TriageResult` component. The triage and spike suites passed 229 tests in 14 files, and TypeScript passed.
  - Gates: `pnpm format:check` and `pnpm verify` passed with 1,336 unit tests in 77 files, three architecture tests, 25 strict OpenSpec validations, and the OpenAPI and skill checks. `pnpm test:coverage` passed 1,336 tests with 99.07% statements, 95.5% branches, 98.98% functions, and 99.67% lines. `pnpm build` exited with code 0. `pnpm test:integration` was not rerun because the change alters no database behavior.
- [x] 2.6 Clarify manual selection after the local code review. The task lets a person choose a candidate "ou busca outro", so selection also replaces a `CNPJ` or `INDICADO` match. `identificacao` keeps the automatic value, a `SELECT_CUSTOMER` step marks the choice, registry alerts from triage stay, and status alerts follow the selected customer. Only text changed in the contract; `pnpm openapi:generate` updated the `TriageResult` description. The runtime scenario is tested in the implementation PR.
- [x] 2.7 Record the requester decisions. The PM delegated the provisional choices to the requester on condition that she is notified. The design and specification now mark them as requester decisions. The requester also decided disk storage on a mounted volume and the ADR 0004 limits; only the model key for live verification comes from the PM.

## 3. Configuration and container — Red, Green, and Refactor

- [ ] 3.1 Create `feat/documentTriageImpl` from the contract branch.
- [ ] 3.2 Red: Write and run the narrow environment tests for missing and empty keys, model defaults and overrides, and the upload directory default. Obtain approval before Green.
- [ ] 3.3 Green: Implement validated environment settings and update `.env.example`, `.gitignore`, the Dockerfile, and Compose. Reuse the exact `unpdf@1.9.1` pin in production dependencies. Choose an exact `multer` release, prefer releases older than two weeks, and explain the choice. Preserve the pnpm lockfile. Pause for any dependency build-script approval prompt.
- [ ] 3.4 Refactor: After approval, review configuration duplication and confirm path and ownership consistency. Rerun the narrow tests.

## 4. File handling — Red, Green, and Refactor

- [ ] 4.1 Red: Write and run storage and file-validation tests using PDFs generated by the tests, including a valid one-page PDF, the three-page boundary, a four-page PDF, a file over the byte cap, and non-PDF bytes. Cover the recorded failure and absence of model calls. Obtain approval before Green.
- [ ] 4.2 Green: Add `document-storage.ts` and implement the approved file acceptance and retention rules. Verify the original filename and the generated storage path. Rerun the narrow tests.
- [ ] 4.3 Refactor: After approval, simplify validation, storage, and failure handling without changing their behavior. Rerun the narrow tests.

## 5. Agent — Red, Green, and Refactor

- [ ] 5.1 Red: Write and run service and request tests with an injected fake Anthropic client. Cover all three classification types and the reason, both read-only tool calls and their limited payloads, document instructions, malformed or schema-invalid output, and HTTP 400 and 413. Verify that `OUTRO` stops at classification. Obtain approval before Green.
- [ ] 5.2 Green: Implement `messages.create` with Zod validation and the tool loop. Update rule 1 of the production instructions. Keep the IA-01 evaluation flow working. Rerun the narrow tests.
- [ ] 5.3 Refactor: After approval, simplify the model response and failure handling. Rerun the narrow tests.

## 6. Customer identification — Red, Green, and Refactor

- [ ] 6.1 Red: Write and run tests for automatic CNPJ matching, a compatible upload indication, a conflicting indicated customer, name candidates with case and accent differences, the five-candidate limit, blocked or inactive customers, and viewer-specific `naCarteira`. Use the confirmed identification rules for the remaining branches. Obtain approval before Green.
- [ ] 6.2 Green: Implement the deterministic customer rules and persist automatic matches through the injected repository. Rerun the narrow tests.
- [ ] 6.3 Refactor: After approval, simplify ranking, projection, and alerts without changing the decided behavior. Rerun the narrow tests.

## 7. Routes and execution record — Red, Green, and Refactor

- [ ] 7.1 Red: Write and run narrow route and persistence tests for multipart intake, the result and inline PDF, roles and ownership, customer selection, discard and final-state conflicts, disabled AI, and the execution trail for success and failure. Include a request above the upload cap and assert the coded file 404. Obtain approval before Green.
- [ ] 7.2 Green: Wire the five operations, repository, and injected dependencies in `create-app.ts` under `/triagem`. Validate requests and serialized responses. Store the triage and its execution consistently. Keep Helmet's existing middleware configuration. Rerun the narrow tests.
- [ ] 7.3 Refactor: After approval, review state races, filesystem failure handling, and result reconstruction. Rerun the narrow tests and the contract drift check.

## 8. Integration and acceptance

- [ ] 8.1 Add and run `triage.integration.test.ts` with PostgreSQL, a temporary upload directory, generated test files, and an injected fake Anthropic client. Cover the task's intake, isolation, error, and execution scenarios against the real route and repository.
- [ ] 8.2 Verify the task's manual acceptance flow using the seeded salesperson Patrícia and two available client PDF samples, one with CNPJ and one without. Keep the client samples in a local directory outside the repository and use a generated four-page PDF for the failure case. Use the fake Anthropic client for this application acceptance check.
- [ ] 8.3 Record the live Claude check as pending until the PM configures the model key in a deployment environment. Record what the fake-client verification demonstrates and the outstanding live evidence.

## 9. Consolidation

- [ ] 9.1 Run `pnpm format:check`, `pnpm verify` including typecheck, `pnpm test:coverage`, `pnpm build`, `pnpm test:integration`, and `pnpm test:container`. Record results, including any Windows Docker blocker and its concrete cause in this file and in the PR, following the DATA-02 precedent.
- [ ] 9.2 Correct the existing SDK dependency notes in ADR 0004 and the IA-01 change summary. Evaluate the storage ADR decision, then write `docs/changes/add-document-triage.md` using the change template and actual verification output.
- [ ] 9.3 Review the implementation and prepare the English stacked PR description based on the contract branch. Include the OpenSpec, ADR decision, test evidence, and handoffs for IA-03, IA-04, IA-05, FRONT-08, and E06. Show git status and obtain authorization for external Git operations. Record peer review before PM review.
