# Design: First administrator and user management errors

See [proposal.md](proposal.md) for the scope and [the delta](specs/user-management/spec.md) for the observable contract.

## Context

- BACK-01 already supports administrator-only user management, password hashing, and protection for the last active administrator. The development seed uses a shared seed password, so production and staging need a dedicated bootstrap command for a personal administrator account.
- BACK-04 already synchronizes ERP salesperson names into `Cliente.codigoVendedor`. `Usuario.codigoVendedor` is unique across all roles and active flags.
- The existing `migrate` service supplies `DATABASE_URL`. The Dockerfile's `migration` stage inherits the build stage with the TypeScript sources, generated Prisma client, and `tsx` available.

## Goals / Non-Goals

**Goals**

- Create the initial account safely in a migrated database, including when two operators invoke the command at the same time.
- Expose which synchronized salesperson names are available and give FRONT-12 stable codes for the existing business statuses.
- Publish the HTTP contract in a stacked PR before changing runtime behavior.

**Non-Goals**

- Last-access tracking, user deletion, self-service password changes, and resolution of the remaining BACK-01 questions.
- A new database schema, migration, image, or Compose service.

## Decisions

### Command and database initialization

Add `prisma/create-admin.ts` and the `db:create-admin` package script `node --import tsx prisma/create-admin.ts` in PR 2. Instantiate the generated `PrismaClient` with `new PrismaPg({ connectionString: process.env.DATABASE_URL })` after validating the environment. Importing `create-database.ts` evaluates `env.ts` even when a database URL is supplied explicitly. That parser requires `ERP_API_URL`, `ERP_API_KEY`, and `SESSION_SECRET`, which the migration service lacks. Direct construction keeps the command usable with the deployment environment it actually needs.

Export a testable operation such as `createFirstAdministrator(database, input)` that returns a creation or refusal result. The CLI entry point validates the environment, calls the operation, writes a Portuguese message, sets `process.exitCode`, and disconnects in `finally` whenever it opened a client. Keep process output and exit handling at the entry point so importing the operation for tests has no CLI side effects.

Trim the name and share the API's trimmed, lowercase email validation rule if it can be reused without pulling in the users module or OpenAPI registration. Keep the password as supplied and enforce its minimum length. Reuse `hashPassword` from `src/shared/security/password.ts`. Output a concise Portuguese refusal for a missing or invalid field or a duplicate email. Use the exact refusal from the delta when an active administrator is present. On success, display only the account name and normalized email as account data. Avoid printing raw Prisma errors or validation inputs because they can carry sensitive values.

### Atomic first-administrator check

Check for an active `ADMINISTRADOR`, check the normalized email, and insert the active administrator in one serializable transaction. Check for an active administrator first so a rerun after success gives the operator the documented refusal. Treat an existing email and a database email uniqueness violation as the same email conflict. Insert with `codigoVendedor: null` and the password hash. Leave inactive administrators and existing credentials intact.

A separate check and insert would allow two invocations with distinct emails to both see an empty set. A row lock on active administrators also covers only rows that already exist. Serializable isolation protects the check when the set is empty. Use a bounded retry on a serialization conflict to recheck current state and return the usual refusal after a competing invocation succeeds.

### ERP salesperson names and occupants

Register the literal `/vendedores-erp` route before routes with `/:id`. Reuse `router.use(authenticate, requireRole("ADMINISTRADOR"))`. Publish the `ErpSalesperson` item schema with a nonempty `codigoVendedor` string (`minLength: 1`) and parse the response with `erpSalespeopleSchema`, its array schema. Use the same schemas for OpenAPI and its example.

Add `listErpSalespeople()` in `users.repository.ts` beside `hasClientsOfSalesperson`. Select the distinct client names and look up their occupants within the users module. Select `id`, `nome`, `ativo`, and `papel` for the response and match on the exact stored name. In PR 2, filter out names whose trimmed value is empty before building the response. Sort in the service using `localeCompare(..., "pt-BR")` so the order follows Portuguese collation in every database environment.

Return the user holding the code in any role, active or inactive. The existing [Leaving the salesperson role scenario](../../specs/user-management/spec.md#scenario-leaving-the-salesperson-role) keeps that user's code. The unique field still prevents a second assignment and causes 409 `VENDEDOR_JA_LIGADO`. The lookup reports ownership for the administrative form and grants no salesperson access.

Confirmed by the PM in the review of #57 (Improvement 1): keep the occupant in any role and add papel so the users screen can explain why a name is taken. Include the rule in the FRONT-12 handoff.

### Stable business errors and request validation

In `users.schemas.ts`, keep the five codes in `USER_PROBLEM_CODES` and export `USER_PROBLEM_STATUS` as `Record<UserProblemCode, { status, type }>`. Use that map as the single source for each code's HTTP status and problem type URI in the OpenAPI examples and description, the contract test, and the router in PR 2. Publish strict `UserProblem` with the fields and statuses in the delta. Tell FRONT-12 to use `codigo` for its display text. Validate the OpenAPI examples for the list, coded responses, and validation response against their schemas.

In `users.router.ts`, let `toProblem()` select the business code and use `USER_PROBLEM_STATUS[codigo]` for the `status` and `type` in `HttpProblem(status, title, detail, type, { codigo })`. Keep `UserConflictError` as one class. Its existing `field` maps `email` to `EMAIL_JA_CADASTRADO` and `codigoVendedor` to `VENDEDOR_JA_LIGADO`. The repository already translates Prisma uniqueness code `P2002` into that class. Verify each field mapping under concurrency. Map `LastAdministratorError`, `UnknownSalespersonError`, and `SalespersonCodeRequiredError` to their corresponding codes from the delta.

Move the cross-field salesperson-code check from the `createUserSchema` refine to `UsersService.create()` in PR 2. An absent or null code then reaches the service, which throws `SalespersonCodeRequiredError` before any repository call. This lets the router return the coded business problem. Remove the refine in the same change that adds the service guard so the live POST continues to reject salespeople without a code throughout the rollout. The PR 1 schemas and OpenAPI can publish the contract while the existing runtime guard remains in place.

Forms send `""` when the salesperson field is empty, and FRONT-12 needs `codigo` to display the appropriate message. The create and update schemas turn a `codigoVendedor` that is empty after trimming into `null`, so it counts as missing, and keep any other value exactly as sent, because it must match the ERP name. When a request would create or leave a `VENDEDOR` without a code, `UsersService` throws `SalespersonCodeRequiredError`. The router maps it to 400 `VENDEDOR_SEM_CODIGO` as specified in #57. For PATCH, an explicitly blank value counts as clearing the code for this check. When the field is omitted, check the stored code.

Keep field validation in Zod. An invalid email or an empty update object still goes through the shared validation problem handler and includes `errors` without `codigo`. Publish both 400 forms in the POST and PATCH response content, using the existing Problem Details response style from the contracts module. Keep the existing status and handling of authentication errors, missing users, and password-reset validation.

- Register `userBadRequestSchema` with `.openapi("UserBadRequest")` so both operations use the same `$ref`.
- Export the `validation-error` URI as a constant from `src/shared/http/problem.ts` and reuse it in the user contract.
- Use the runtime `detail` in the 409 examples for `VENDEDOR_JA_LIGADO`: `A user with this codigoVendedor already exists.`

### Stacked delivery and Docker usage

Publish the delta, contract schemas, OpenAPI definitions, and contract tests from `feat/firstAdministrator` so FRONT-12 can start with mocks. Stack the runtime implementation on `feat/firstAdministratorImpl`. After the contract merges, retarget the implementation to `develop` and refresh the branch before final review, with Luana reviewing first and the PM reviewing after peer approval.

Document the one-time command in the README Docker section with the existing service, after migrations:

```sh
docker compose run --rm -e ADMIN_NAME=… -e ADMIN_EMAIL=… -e ADMIN_PASSWORD=… migrate node --import tsx prisma/create-admin.ts
```

Use the first account to sign in and create subsequent administrators from the user management screen. Include the setup and rerun behavior in the QA-01 handoff to the PM.

### Creating the administrator on hosted environments

The deployed image omits `tsx` and `src/`. For hosted staging on Railway and for production, run `pnpm db:create-admin` from a developer machine after applying migrations. Set `DATABASE_URL` to the target database's connection URL, using the public connection URL on Railway, and supply `ADMIN_PASSWORD` through the environment. Keep both values out of chats, PRs, and docs. Suggest packaging the command into the deployed image as a follow-up for QA-01.

## Risks / Trade-offs

- A concurrent bootstrap can observe an empty table unless the check and insertion share a concurrency-safe transaction. Verify the losing process reports the expected refusal and stores no second administrator.
- A stale or inactive occupant can look selectable if the list hides it. Returning the current owner lets FRONT-12 explain the same uniqueness rule the write path enforces.
- Publishing a coded 400 alongside the existing validation shape requires consumers to distinguish them by the presence of `codigo`. Verify both response shapes with contract and router tests.

## Migration Plan

Apply the existing migrations, then bootstrap one personal administrator through the migration image in Docker Compose or from a developer machine for hosted environments. The change requires no schema migration. Reverting the implementation removes the command, list, and coded responses. Accounts already created remain valid because they use the existing user schema and authentication flow.
