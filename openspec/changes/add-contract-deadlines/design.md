# Design: Contract deadlines

See `proposal.md` for the motivation and `specs/contract-deadlines/spec.md` for the observable contract.

## Context

- DATA-01 created `Contrato` with a unique `numero`, date-only term and notice deadline fields, client and document relations, and notice handling fields reserved for BACK-12. BACK-01 supplies sessions and role checks, and BACK-03 supplies the client dependency.
- BACK-05 introduced the shared Recife business date and calendar-day arithmetic. The triage spike already implements RN-11 in `calcularDataLimiteAviso`.
- The change is named `add-contract-deadlines`. Use an `ADDED` delta for the new `contract-deadlines` capability because `evaluate-document-reading-for-triage` is still active and its notice deadline requirement has not been archived. The API spec covers saving and reading contracts, and the spike retains its document-reading behavior.

## Goals / Non-Goals

**Goals**

- Keep one source for the deadline calculation and one set of schemas for runtime validation and OpenAPI.
- Keep contract status consistent across list, detail, and create responses, with a clock that tests can control.
- Publish an API contract that FRONT-07 and FRONT-09 can mock before the routes are available.

**Non-Goals**

- Notice handling and the notice list belong to BACK-12. Document upload belongs to IA-02, and connecting the agent proposal to the form belongs to IA-04.
- The API surface is limited to list, detail, and create.

## Decisions

### Contract first, two stacked pull requests

The first PR targets `develop` from `feat/contractDeadlines`. It includes the OpenSpec change, `contracts.schemas.ts`, `contracts.openapi.ts`, `contracts.openapi.test.ts`, registration in both `scripts/generate-openapi.ts` and `scripts/check-openapi.ts`, and regenerated `openapi.json`. The router, service, and repository belong to the implementation PR. This lets the frontend start with mocks and avoids the duplicated contract changes that led to conflicts between PRs #33 and #34.

The implementation uses `feat/contractDeadlinesImpl`, created from `feat/contractDeadlines` and initially targeting that branch. After the first PR merges, retarget the second to `develop` and update its branch from `develop` before final review, since the update resets approvals. The peer reviews first and the PM follows because the seed and triage paths require critical-area review. Include FRONT-07, FRONT-09, IA-04, S3T15, and BACK-12 in the handoff; IA-04 imports `calcularDataLimiteAviso` from `src/shared/contracts/`.

### Module and access

Scaffold `src/modules/contracts` with `pnpm gen:module contracts`. Write the router, repository, and OpenAPI registration by hand using `src/modules/dashboard/` as the model. Keep Prisma queries in the repository, business decisions in the service, and validation and HTTP mapping in the router. Register the router at `/contratos` in `src/app/create-app.ts`. This follows the repository's dependency direction and keeps the service testable with injected dependencies.

Apply `router.use(authenticate, requireRole("GERENTE"))` before declaring the routes. PRD 4.2 assigns contracts to the sales manager. Running session authentication first gives a request without a session 401 and an authenticated request with another role 403.

### Deadline and shared calculation

Store `dataLimiteAviso` at creation as `calcularDataLimiteAviso(fim, avisoPrevioDias)`. The stored value captures the calendar-day deadline for the reviewed term (RN-11 and RN-19). When an addendum applies, the submitted dates already represent its most recent term. Use those dates directly, and keep `temAditivo` as a flag. `arquivo` holds the PDF filename because triage owns the upload.

In Green, use `git mv` to move `src/modules/triage/notice-deadline.ts` and `notice-deadline.test.ts` to `src/shared/contracts/`. The ESLint boundaries rule disallows imports between modules. The shared path gives contracts and triage one implementation of RN-11 and keeps the existing calculation tests with it. In `scripts/agent-spike/grader.ts`, update only the existing import. The spike already has an exception for its imports from `src/`, and this move adds zero new imports from `src/` to scripts.

### Status and Recife business date

Derive `situacao` at read time because it changes with the date even when the stored contract is unchanged. Derive it for the create response as well. Inject the clock into the service and take `hoje` from `businessDate(now)` in `src/shared/credit/business-date.ts`. Using the same Recife date for every item and count in a request keeps the response consistent around midnight and lets tests freeze the reference date.

Use the pure function `getNoticeStatus(contrato, hoje)` to return `{ situacao, diasAteDataLimite }`. Compute the signed day count with `daysBetween(hoje, dataLimiteAviso)`. Apply these rules in order.

1. If `fim < hoje`, return `VENCIDO`. The end of the term takes precedence after its last valid day.
2. If `dataLimiteAviso < hoje`, return `PRAZO_DE_AVISO_VENCIDO`. The deadline itself is still a day on which notice can be given.
3. If `diasAteDataLimite <= ANTECEDENCIA_AVISO_DIAS`, return `AVISAR`. Define the single `ANTECEDENCIA_AVISO_DIAS = 30` constant in the service, using the confirmed notice window.
4. Otherwise, return `EM_DIA`.

`renovacaoAutomatica` is returned as contract data. The status depends only on the dates. The frontend formats the notice text from `dataLimiteAviso`.

### List and response shapes

Validate the list query strictly. The only optional keys are `situacao` (the four-value enum) and `clienteId` (UUID). Use both filters together when supplied. Reject invalid or unknown keys with 400 so a mistyped filter cannot silently broaden the list.

Sort by `dataLimiteAviso` ascending to surface the most urgent contracts first, then by `numero` for deterministic ties. Count the statuses across the full set before filtering because FRONT-07 uses `resumo` for dashboard totals. The expected list is small, and FRONT-09 paginates locally.

Share list-item fields between list, detail, and create, and share the complete detail schema between GET by ID and POST. Serialize calendar dates as `YYYY-MM-DD` and `criadoEm` as a full ISO date-time to preserve their distinct meanings. Use `null` for absent optional values in the detail so the response mirrors the existing nullable columns. Return `avisoTratadoEm: null` from every route until BACK-12 owns that behavior.

### Validation, HTTP errors, and conflicts

Use Zod for query, path, and body validation and parse responses with the same schemas that generate OpenAPI. The POST body uses `z.strictObject` so extra fields such as `dataLimiteAviso` and `situacao` produce 400 and derived values stay under server control. Require date-only calendar values, non-negative integers for day counts and cents, and booleans for `renovacaoAutomatica` and `temAditivo`. Require a nonempty `numero` without surrounding whitespace so the unique identifier is unambiguous on input. Accept a same-day term, since its one date is within the term, and return 400 when the end precedes the start.

- **Numeric bounds on create.** Accept `prazoPagamentoDias` and `volumeMinimoCentavos` from 0 through 2,147,483,647, the non-negative range of PostgreSQL's signed 32-bit `INTEGER` columns. Accept `avisoPrevioDias` from 0 through 3,650. The task owner chose approximately ten years as ample notice for DistriLux contracts without consulting the PM. This limit can be revisited.
- **Earliest supported date.** Use `0001-01-01` as the common lower bound for `inicio` and the calculated notice deadline. Check `inicio` at body validation to report an `inicio` field error before persistence. The deadline refinement compares the notice period with the calendar days between that minimum and `fim` using the shared `daysBetween` helper. The OpenAPI description of the POST 400 response documents the start-date bound, and the description of `fim` documents the term order and deadline bound.
- **PDF filename.** Require a nonempty `arquivo` without slash or backslash characters because the create request carries the PDF filename alone.
- **400 and 404 on detail.** A malformed UUID fails request validation with 400. A well-formed UUID with no record returns 404 because the lookup was valid and the resource was absent.
- **422 and 409 on create.** A well-formed but missing client or document UUID returns 422 because the requested relation cannot be resolved. A duplicate `numero` returns 409 because it conflicts with an existing contract. Map Prisma's contract-number uniqueness violation to 409 so concurrent valid requests produce one 201 and one 409.
- Use `src/shared/http/problem.ts` for error responses so clients can handle them using the API's existing Problem Details format.

### Problem codes for contract creation

Define `CONTRACT_PROBLEM_CODES` as a single `as const` tuple in `contracts.schemas.ts`, following `ORDER_PROBLEM_CODES` in `orders.schemas.ts`. Define `CONTRACT_PROBLEM_TYPES` in the same file as a map from each code to its Problem Details `type` URI.

| Code                       | HTTP status | Problem type                                                 |
| -------------------------- | ----------- | ------------------------------------------------------------ |
| `CONTRATO_JA_CADASTRADO`   | 409         | `https://distrilux.dev/problems/contract-already-registered` |
| `CLIENTE_NAO_ENCONTRADO`   | 422         | `https://distrilux.dev/problems/client-not-found`            |
| `DOCUMENTO_NAO_ENCONTRADO` | 422         | `https://distrilux.dev/problems/document-not-found`          |

Publish `ContractCreateProblem` for the POST 409 and 422 responses. Use `z.strictObject` with `type`, `title`, `status` (409 or 422), `detail`, `instance`, `requestId`, and `codigo` drawn from the tuple. Describe the status associated with each code in the OpenAPI description of `codigo`. The frontend selects the message using `codigo`, which lets the API keep `detail` as a developer-facing explanation. In the implementation PR, the service passes `codigo` in the `extensions` of `HttpProblem`. IA-04 will extend the same definitions with the 409 code `DOCUMENTO_JA_CONFIRMADO`.

The 400 validation response continues to use `ContractProblem` with no `codigo`. Keep the `["fim"]` validation path for an end date before the start date so the response identifies `fim` in `errors`.

### Relative seed dates

Use fictional contract numbers `CT-SEED-01` through `CT-SEED-04` for the seeded clients `C9001` and `C9002`. Count offsets from the seed run's Recife business date so the frontends have all four statuses regardless of the day the environment is set up.

| Status                   | Seeded client | Example dates relative to the seed run       |
| ------------------------ | ------------- | -------------------------------------------- |
| `EM_DIA`                 | `C9002`       | Deadline in 60 days                          |
| `AVISAR`                 | `C9002`       | Deadline in 10 days                          |
| `PRAZO_DE_AVISO_VENCIDO` | `C9002`       | Deadline 5 days ago and term ends in 25 days |
| `VENCIDO`                | `C9001`       | Term ended 10 days ago                       |

The expired fixture is the only contract for `C9001` so S3T15 can show the expired-contract notice for that active client.

Keep each stored deadline consistent with its end date and notice period. Upsert by `numero` to refresh the dates on later runs while keeping one row per fixture.

## Risks / Trade-offs

- The unpaginated list reads all contracts to return consistent global counts with filtered results. The current volume is small and the frontend provides paging.
- Seed examples age when the seed is left untouched. Rerunning the seed refreshes their dates and preserves the four statuses for the run date.
- Concurrent creates can race for the same number. Verify that PostgreSQL enforces the unique constraint and the API maps the losing write to 409.
- The open work in PRs #37, #40, #41, and #42 may also touch app registration and the OpenAPI scripts or artifact. Regenerate `openapi.json` with `pnpm openapi:generate` after resolving those changes, so the generated file reflects every registered route.

## Migration Plan

The existing schema supports the API and seed. Publish the OpenAPI contract first and deploy the routes with the implementation PR. Roll back by reverting the application changes. Existing contract rows remain valid.
