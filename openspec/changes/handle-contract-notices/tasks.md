## 1. SDD

- [x] 1.1 Read E03, the BACK-11 and IA-04 changes, and the code they describe. Write the proposal, the design, the `contract-deadlines` delta, and the new `pending-notices` spec. Review them with the requester before any test.
- [x] 1.2 Run `pnpm spec:validate` and `openspec validate handle-contract-notices --strict`: valid, 33 of 33.

## 2. Red

- [x] 2.1 Developer writes the contract tests first: list and detail with `avisoTratadoEm` and `avisoTratadoPorNome` (schemas, service, router); `POST /contratos/:id/aviso-tratado` for `AVISAR` and `PRAZO_DE_AVISO_VENCIDO` (200), `EM_DIA` and `VENCIDO` (409 `CONTRATO_SEM_AVISO`), already handled (409 `AVISO_JA_TRATADO`), 400, 404, 401, and 403 for the other roles; the OpenAPI definition with `ContractNoticeProblem`.
- [x] 2.2 Developer writes the notices tests: `GET /avisos` with only unhandled contracts in the two statuses, the list order and fields, a handled notice that then passes its deadline, the orders waiting one business day (out) and two (in) with a weekend between, the Recife date of the start, decided and other statuses, oldest first, 400, 401, and 403; the OpenAPI definition.
- [x] 2.3 Developer writes the PostgreSQL integration tests: handling stores the manager and the time, two concurrent requests give 200 and 409, the order query reads the latest entry into `AGUARDANDO_FINANCEIRO`, and the seed shows `CT-SEED-03` and `CT-SEED-02` and clears a handled seed notice on rerun.
- [x] 2.4 Run the new tests and typecheck, and record the expected failures. Result, 10/12, Node 22.23.5. Spec first: the "Recife date of the start" scenario now uses a Thursday-night entry (Friday in UTC), since the Friday case gave the same answer in UTC, and a "Recife date of today" scenario was added.
  - Unit, contracts and notices: `pnpm exec vitest run src/modules/contracts src/modules/notices --exclude "**/*.integration.test.ts"` gives 32 failed, 124 passed (156), plus the three new notices files, which fail to load because `notices.schemas.js`, `notices.service.js`, and `notices.router.js` do not exist. The list item rejects `avisoTratadoPorNome` (strict) and declares `avisoTratadoEm` null, so the router list, detail, and create cases answer 400; `contractNoticeProblemSchema` and its codes do not exist; the service has no `markNoticeHandled`; the route answers 404; the OpenAPI has no `/contratos/{id}/aviso-tratado` and no `avisoTratadoPorNome`. "rejects a handled time that is not a full date-time" already passes, since `z.null()` rejects any string; it guards the Green change.
  - Typecheck fails only on `avisoTratadoPorNome`, `markNoticeHandled`, the notice problem exports, and the missing notices files.
  - Integration (`contracts.integration.test.ts` notice handling and seed rerun, `notices.integration.test.ts`): not run, Docker is not running.

## 3. Green

- [x] 3.1 Move the contract list item and status schemas to `src/shared/contracts/contract-list-item.schemas.ts`; return `avisoTratadoEm` and `avisoTratadoPorNome` from the contracts repository and service.
- [x] 3.2 Add `markNoticeHandled` with the ordered checks and the conditional update, the route, `ContractNoticeProblem`, and the OpenAPI operation.
- [x] 3.3 Add the `notices` module (schemas, OpenAPI, repository, service, router) and wire `ContractNoticeSource` in `src/app/create-app.ts`.
- [x] 3.4 Clear the handled notice of the seed contracts. Regenerate `openapi.json` with `pnpm openapi:generate`.
- [x] 3.5 Run the Red tests, typecheck, and lint, and record the results. Result, 10/12, Node 22.23.5:
  - `contract-list-item.schemas.ts` in `src/shared/contracts/` holds the status, the list item (`avisoTratadoEm` as a nullable date-time, `avisoTratadoPorNome`), and the number and lead-time rules the create body reuses; the tests import the list item from there.
  - Contracts: the repository reads the handler's name and stores the handling with `updateMany` where `avisoTratadoEm` is null; `markNoticeHandled` checks 404, `AVISO_JA_TRATADO`, `CONTRATO_SEM_AVISO`, then stores with the service clock; `POST /:id/aviso-tratado` takes an empty body; `ContractNoticeProblem` is published with one example per code.
  - Notices: schemas, OpenAPI, repository (latest `HistoricoStatus` into `AGUARDANDO_FINANCEIRO`, `atualizadoEm` without history), service, and router. `create-app.ts` builds one `ContractsService` for `/contratos` and for the notices. The seed clears the handled notice. `openapi.json` regenerated.
  - Two test-only fixes: the router fixture uses `satisfies` instead of `as const` (readonly arrays), and the omitted-field cases use `delete` (lint).
  - Same command as Red: 8 files, 170 of 170. Whole unit suite: 101 files, 1913 of 1913. Typecheck, lint, and `openapi:check` pass. Integration not run: Docker is not running.

## 4. Refactor

- [x] 4.1 Improve the changed code without changing behavior, keeping module isolation; rerun the affected suites and record the result. Done, 10/12: `clientReferenceSchema` in `contract-list-item.schemas.ts` is the client of both the contract and the order items, inline as before, so `openapi:check` passes without regenerating. Contracts and notices unit: 8 files, 170 of 170; typecheck and lint pass.

## 5. Consolidation

- [x] 5.1 Review with `/citi-review-change`, `/citi-code-review`, and `/code-review`, and fix the findings with tests. Reviews, 10/12: `/citi-code-review` asks for changes (1 critical); `/code-review` finds no correctness bug, 4 nits.
  - Critical, spec and docs: `avisoTratadoPorNome` breaks the web's strict contract list. The proposal and design now call it breaking, and the web E03 change ships in the same release (requester's choice, design decision 7; ADR 0013 at close).
  - Spec first: no `atualizadoEm` fallback (an order without history is not listed); a non-JSON body returns 400; the route publishes its optional empty JSON body; `/avisos` publishes its errors as Problem Details; the decided and other-status scenarios name every status.
  - Red: run the integration tests written in Red against the code without the behavior; then add tests for the OpenAPI body and Problem Details, the form body, `RECUSADO`, `BLOQUEADO_POR_CREDITO`, `ENVIADO_AO_ERP`, an order without history, a handled notice that then passes its deadline (end to end), and the repository answering null for a handled notice. Rename the race test to what it guarantees and isolate the notices integration tests.
  - Red, Node 22.23.5, Docker running:
    - Integration tests from the first Red, against the code without the behavior (contracts service, repository, router, `create-app.ts`, and seed stashed, then restored and compared with a copy): `pnpm exec vitest run --config vitest.integration.config.ts src/modules/contracts/contracts.integration.test.ts src/modules/notices/notices.integration.test.ts` gives 19 failed. The responses miss `avisoTratadoPorNome`, so they fail the new schema with 400 instead of 201 or 200, and `/aviso-tratado` and `/avisos` answer 404.
    - New unit tests: 5 failed, 170 passed (175). The route publishes no request body; a form body answers 200; the `/avisos` errors have no Problem Details content.
    - New integration tests: 1 failed, 26 passed (27). An order without history, last updated a week ago, is listed through the `atualizadoEm` fallback. `RECUSADO`, `BLOQUEADO_POR_CREDITO`, `ENVIADO_AO_ERP`, the handled notice whose deadline then passes, and the repository answering null for a handled notice already pass: they cover existing behavior. The race test is renamed to "answers one 200 and one 409 AVISO_JA_TRATADO to two requests at once", and the notices integration tests reset the handled notices and their orders before each test.
  - Green: the route publishes its optional empty JSON body; `/avisos` publishes 400, 401, and 403 with `NoticesProblem` (the notices module cannot import the contracts problem); the router answers 400 when the request declares a body (`content-length` above 0 or `transfer-encoding`) that is not JSON, since `request.is()` without a type does not detect a body; the notices repository lists only orders with a history entry into `AGUARDANDO_FINANCEIRO`. `openapi.json` regenerated. Unit contracts and notices: 8 files, 175 of 175; integration (contracts and notices): 27 of 27; typecheck, lint, and `openapi:check` pass.
  - Refactor: none needed, with the requester's approval. Each module keeps its own problem schema, as `OrderProblem` and `ContractProblem` do, and `hasBody` is a short local helper.
- [x] 5.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`, and record the results in the PR. Before the reviews, 10/12, Node 22.23.5:
  - `format:check` passed; `verify`: 101 files, 1913 tests, architecture 3 of 3, OpenSpec 33/33, `openapi:check`, and `skills:check`; `build` passed; `test:coverage`: 1913 tests, 97.82% statements, 94.69% branches, 96.53% functions, 98.38% lines; `test:integration`: 18 files, 250 of 250.
  - The integration tests written in Red first ran after Green, with Docker started: they were never seen failing.
  - After the review fixes, 10/12: `format:check` passed; `verify`: 101 files, 1918 tests, architecture 3 of 3, OpenSpec 33/33, `openapi:check`, and `skills:check`; `build` passed; `test:coverage`: 1918 tests, 97.82% statements, 94.69% branches, 96.53% functions, 98.38% lines (measured on `src/shared/**` only); `test:integration`: 18 files, 253 of 253.
- [x] 5.3 Write `docs/changes/handle-contract-notices.md` and evaluate an ADR; write the handoff for the web and app changes (routes, codes, and the counter as the sum of both lists). Done, 10/12: the change summary (its Usage section is the web and app handoff) and ADR 0013, created with the requester's approval since the change alters the published `ContractListItem` and a module boundary.

## 6. PM review fix (11/12)

- [x] 6.1 `GET /avisos` and its schemas were missing from `openapi.json`: `scripts/generate-openapi.ts` and `scripts/check-openapi.ts` import each module's OpenAPI document by hand, and `notices` was left out, so `openapi:check` passed without it. Red: `tests/architecture/openapi-registration.test.ts`, which requires both scripts to import every `src/modules/*/*.openapi.ts`, failed for `notices`. Green: both scripts import it, and `openapi.json` is regenerated with `/avisos`, `Notices`, `OrderWaitingForFinance`, and `NoticesProblem`.
