## 1. SDD — Branch and specification

- [x] 1.1 Refresh `origin/develop` and create `feat/documentTriage` from it.
- [x] 1.2 Follow the OpenSpec CLI instructions for each artifact. Write the proposal, design, specification scenarios, and implementation tasks. Record the decisions awaiting confirmation.
- [x] 1.3 Run strict OpenSpec validation for this change and the repository. `openspec validate add-document-triage --strict --no-interactive` passed. `openspec validate --all --strict --no-interactive` passed with 25 items and no failures.
- [ ] 1.4 Review the artifacts with the requester. Before the affected Red phase, resolve each acceptance decision and update the OpenSpec scenarios. Resolve the unreadable message and exact Problem Details codes with the requester before publishing the contract.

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

## 3. Configuration and container — Red, Green, and Refactor

- [x] 3.1 Create `feat/documentTriageImpl` from contract commit `07ec54a`.
- [x] 3.2 Red: Specify and test empty-key handling, the upload directory and model defaults, and independent overrides.
  - `pnpm exec vitest run src/shared/config/env.test.ts -t "treats an empty Anthropic key as absent"` failed with `too_small` at `ANTHROPIC_API_KEY`, because the current schema requires at least one character.
  - `pnpm exec vitest run src/shared/config/env.test.ts --pool=threads --maxWorkers=1` reported 5 expected failures and 15 passing tests. The other four failures show that the parser currently omits the three triage settings and their overrides. Vitest reported the existing Windows Vite shutdown warning after the results.
- [x] 3.3 Green: With requester approval, implement validated triage settings and update `.env.example`, `.gitignore`, the Dockerfile, and Compose. Reuse `parseEnvironment` in typed app fixtures.
  - `pnpm add multer@2.5.0 unpdf@1.9.1 --save-prod --save-exact --ignore-scripts` and `pnpm add @types/multer@2.3.0 --save-dev --save-exact --ignore-scripts` succeeded. The manifest and lockfile contain the approved exact versions. Neither command emitted a dependency build-script warning.
  - The isolated empty-key test passed. `pnpm exec vitest run src/shared/config/env.test.ts --pool=threads --maxWorkers=1` passed all 20 tests and exited with code 0 after the Windows Vite shutdown warning. `pnpm exec vitest run src/app/create-app.test.ts --pool=threads --maxWorkers=1` passed 10 tests.
  - The rendered Docker Compose settings passed an assertion that `triage-uploads` mounts at the API's `UPLOADS_DIR`, `/app/data/uploads`, and that all three model environment variables reach the API. An isolated run on the Dockerfile's base image confirmed that the `node` user can write to the created directory and printed `node:node 755 /app/data/uploads`.
  - Project typechecking, targeted ESLint and formatting checks, and strict OpenSpec validation passed.
- [x] 3.4 Refactor: With requester approval, review the configuration, confirm path and ownership consistency, and rerun the narrow tests and applicable verification.
  - Grouped the optional model settings in `.env.example`. The Compose check confirmed that the named volume and API upload directory match and that both model IDs and the optional key reach the container.
  - `pnpm exec vitest run src/shared/config/env.test.ts src/app/create-app.test.ts --pool=threads --maxWorkers=1` passed 30 tests in two files. TypeScript, targeted ESLint and formatting, and 25 strict OpenSpec validations passed.
  - An isolated probe ran the built `distrilux-portal:smoke` image with the image's `node` user and an explicitly empty Anthropic key. It imported `multer` and `unpdf`, checked write access to `/app/data/uploads`, and received a successful internal `GET /health/live` from the API.
  - `pnpm test:container` exited with code 0 on Windows. Docker built both production and migration images, applied all three existing migrations to the temporary PostgreSQL instance, and printed `Production container smoke test passed.`

## 4. File handling — Red, Green, and Refactor

- [x] 4.1 Red: Write and run storage and file-validation tests using generated PDFs. Cover one and three pages, the byte boundary and one byte over, a retained four-page PDF, non-PDF bytes, and a corrupt PDF with a valid header. Verify readability and storage outcomes. Cover the HTTP response and zero model calls through the route tests in Phase 7.
  - `pnpm exec vitest run src/modules/triage/document-storage.test.ts -t "stores a readable 1-page PDF" --pool=threads --maxWorkers=1` failed at the missing storage assertion. The unfiltered command for that file reported 9 expected assertion failures, all `Document storage is missing from the triage module`. Vitest printed its Windows Vite shutdown warning after the results.
  - A separate parser check with `unpdf` opened the generated one-, three-, and four-page PDFs and the exact 5,242,880- and 5,242,881-byte fixtures. It rejected the corrupt fixture with a PDF header. Targeted TypeScript, ESLint, and formatting checks passed.
- [x] 4.2 Green: Obtain requester approval to start. Add `document-storage.ts` and implement the approved file acceptance and retention rules. Verify the generated storage path and original bytes. Rerun the narrow tests.
  - `pnpm exec vitest run src/modules/triage/document-storage.test.ts --pool=threads --maxWorkers=1` passed all 9 tests, including original-byte retention and the exact file-size boundary. Vitest printed the Windows Vite shutdown warning and exited with code 0.
- [x] 4.3 Refactor: After approval, review validation, storage, and failure handling. Replace the Red-only dynamic loader and duplicate interface with a direct import in the tests.
  - `pnpm exec vitest run src/modules/triage/document-storage.test.ts --pool=threads --maxWorkers=1` exited with code 0 and all 9 tests passed. The production storage implementation did not change.

## 5. Agent — Red, Green, and Refactor

- [x] 5.1 Red: Write and run service and request tests with an injected fake Anthropic client. Cover all three classification types and the reason, both read-only tool calls and their limited payloads, document instructions, malformed or schema-invalid output, and HTTP 400 and 413. Verify that `OUTRO` stops at classification. Obtain approval before Green.
  - `node node_modules/vitest/vitest.mjs run src/modules/triage/triage.service.test.ts --pool=threads --maxWorkers=1 -t "returns a purchase order reason"` failed at `Triage agent service is missing` (1 failed, 10 skipped).
  - `node node_modules/vitest/vitest.mjs run src/modules/triage/triage.service.test.ts src/modules/triage/triage-request.test.ts src/modules/triage/triage.schemas.test.ts --pool=threads --maxWorkers=1` reported 13 expected assertion failures and 67 passing existing tests. Eleven assertions showed the missing service. The other two showed the missing production classification and extraction request builders.
- [x] 5.2 Green: Implement `messages.create` with Zod validation and the tool loop. Update rule 1 of the production instructions. Keep the IA-01 evaluation flow working. Rerun the narrow tests.
  - The same narrow Vitest command for the three files passed all 80 tests. `node node_modules/vitest/vitest.mjs run src/modules/triage scripts/agent-spike --pool=threads --maxWorkers=1` passed all 240 tests in 16 files, including the IA-01 evaluation tests. All model responses in these tests came from test doubles.
  - TypeScript, targeted ESLint and Prettier, and strict OpenSpec validation passed. `pnpm openapi:check` passed outside the Windows filesystem sandbox after the sandboxed `tsx` launcher failed before executing the check with `uv_os_get_passwd returned ENOMEM`.
- [x] 5.3 Refactor: Replace the Red-only imports with direct imports. Carry the validated tool name from lookup to the execution trace without a type assertion.
  - `node node_modules/vitest/vitest.mjs run src/modules/triage/triage.service.test.ts src/modules/triage/triage-request.test.ts --pool=threads --maxWorkers=1` passed all 28 tests. The full triage and IA-01 spike test run passed 240 tests in 16 files. TypeScript and targeted ESLint passed.

## 6. Customer identification — Red, Green, and Refactor

- [x] 6.1 Red: Record provisional customer identification decisions and run tests for automatic CNPJ matching, compatible and conflicting upload indications, name candidates and their order, no match, blocked and inactive customers, and viewer-specific `naCarteira`.
  - `node node_modules/vitest/vitest.mjs run src/modules/triage/customer-identification.test.ts --pool=threads --maxWorkers=1 -t "matches the complete CNPJ"` reported 1 expected assertion failure at `Triage customer identification is missing` and 12 skipped tests.
  - `node node_modules/vitest/vitest.mjs run src/modules/triage --pool=threads --maxWorkers=1` reported 13 expected assertion failures at that same check and 112 passing existing tests. TypeScript, targeted ESLint and strict OpenSpec validation passed.
  - After clarifying the unregistered CNPJ decision, the isolated `-t "conflicting CNPJ"` run reported two expected assertion failures at the same missing-module check. The cases cover an indicated customer included among the candidates and no matching candidates, with the original CNPJ preserved in both.
- [x] 6.2 Green: Implement deterministic identification and portfolio projection against the injected customer directory. Pass the selected record to the triage result so Phase 7 can persist the customer ID.
  - The two conflicting CNPJ cases passed. `node node_modules/vitest/vitest.mjs run src/modules/triage --pool=threads --maxWorkers=1` then passed all 126 tests after a retry by itself. The parallel run hit Vitest's five-second timeout on the first dynamically imported identification test. The shared CNPJ and portfolio suites passed all 31 tests. TypeScript and targeted ESLint passed.
- [x] 6.3 Refactor: Use direct imports in the identification tests and make exact-name priority explicit. Keep the tested, deterministic tie-break by the unique ERP customer code.
  - `node node_modules/vitest/vitest.mjs run src/modules/triage/customer-identification.test.ts --pool=threads --maxWorkers=1` passed all 14 tests. The combined triage, spike, CNPJ, and role suites passed all 285 tests in 19 files. TypeScript and targeted ESLint passed.

## 7. Routes and execution record — Red, Green, and Refactor

- [x] 7.1 Red: Specify multipart and operational failures, then test the five routes, role and document access, file retention, customer selection, discard conflicts, and the execution record with synthetic PDFs and a fake model client. Test mounting at the real app entry point and the repository's atomic nested write.
  - `node node_modules/vitest/vitest.mjs run src/app/create-app.test.ts --pool=threads --maxWorkers=1 -t "mounts the triage routes"` failed with `expected 401 "Unauthorized", got 404 "Not Found"` because the app does not mount the route yet.
  - `node node_modules/vitest/vitest.mjs run src/modules/triage/triage.router.test.ts src/modules/triage/triage.repository.test.ts src/app/create-app.test.ts --pool=threads --maxWorkers=1` reported 28 expected failures and 10 passing existing tests. The 25 router and two repository tests failed at the assertions for the missing modules. The generated one-page, four-page, exact-limit, and over-limit PDF fixtures opened with the real `unpdf` parser.
  - The focused `-t "ambiguous|definite rejection|foreign-key"` run reported three expected assertion failures before implementing write rejection and retention.
- [x] 7.2 Green: Wire the five operations, repository, and injected dependencies in `create-app.ts` under `/triagem`. Validate requests and serialized responses. Store the document and execution in a single Prisma write. Preserve retained PDFs for ambiguous write failures and log only the document ID with the warning.
  - The focused route, repository, and app test run passed all 41 tests. `node node_modules/vitest/vitest.mjs run src/modules/triage src/app/create-app.test.ts tests/architecture --pool=threads --maxWorkers=1` passed all 170 tests in 11 files. TypeScript, targeted ESLint and Prettier, strict OpenSpec validation, and `pnpm openapi:check` passed.
- [x] 7.3 Refactor: Replace temporary dynamic imports and duplicate contracts with direct, typed test fixtures. Use the real storage removal operation in the tests. Review conditional state updates, result reconstruction, and PDF retention.
  - The combined triage, app, and architecture test run passed 170 tests in 11 files. `pnpm openapi:check` exited with code 0, and the published document was unchanged.

## 8. Integration and acceptance

- [x] 8.1 Add and run `triage.integration.test.ts` with PostgreSQL, a temporary upload directory, generated test files, and an injected fake Anthropic client. Verify 400 with no rows or file when `arquivo` is missing, and 201 with `ERRO` and linked records for an oversized upload without storing the file or calling the model.
  - `pnpm test:integration src/modules/triage/triage.integration.test.ts` passed all 14 tests in one file on Windows with Docker 29.9.3 and PostgreSQL 17. The suite also tested the two name candidates, permissions, PDF reads, classified documents, safe provider errors, and concurrent discard. TypeScript, targeted ESLint, and formatting passed.
- [x] 8.2 Verify the task's acceptance flow through the app as the seeded salesperson Patrícia. Use two order PDFs from the supplied archive kept outside the repository in the designated local sample directory. Use a generated four-page PDF and an injected fake model in the same check.
  - The PDF with a CNPJ returned `PEDIDO` and `CNPJ` with a reason, the matched customer, and three steps. The other PDF returned `NOME` with two candidates. The four-page PDF returned `ERRO` and null classification, and all three triages had a linked execution. This local check used an isolated seeded database and programmed model replies. No client PDF was used in repository tests. The classification reason and name candidates in the manual run came from fake model replies with synthetic registry data.
- [x] 8.3 Record live Claude confirmation as a PM-owned follow-up. The application evidence covers the request flow, persisted results, execution history, and early rejection. Live classification quality and end-to-end latency remain to be confirmed in an environment with an externally supplied credential. Timing budgets and cost measurement remain in IA-05.

## 9. Consolidation

- [ ] 9.1 Run `pnpm format:check`, `pnpm verify` including typecheck, `pnpm test:coverage`, `pnpm build`, `pnpm test:integration`, and `pnpm test:container`. Record results, including any Windows Docker blocker and its concrete cause in this file and in the PR, following the DATA-02 precedent.
- [ ] 9.2 Correct the existing SDK dependency notes in ADR 0004 and the IA-01 change summary. Evaluate the storage ADR decision, then write `docs/changes/add-document-triage.md` using the change template and actual verification output.
- [ ] 9.3 Review the implementation and prepare the English stacked PR description based on the contract branch. Include the OpenSpec, ADR decision, test evidence, and handoffs for IA-03, IA-04, IA-05, FRONT-08, and E06. Show git status and obtain authorization for external Git operations. Record peer review before PM review.
