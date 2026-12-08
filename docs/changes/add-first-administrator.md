---
change_id: add-first-administrator
date: 2026-12-07
status: in-progress
owners: [Beatriz R. de Holanda Cavalcanti]
tags: [users, administration, erp, api, back-14]
related_adrs: []
openspec_change: openspec/changes/add-first-administrator/
---

# First administrator and user management (BACK-14)

## Objective

Let the deployment operator create a personal first-administrator account in a migrated database. Give FRONT-12 the synchronized ERP salesperson names and stable error codes for the user management form.

## Change made

- `pnpm db:create-admin` uses `DATABASE_URL` directly. It validates `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`, normalizes the name and email, and hashes the password with the existing Argon2id helper. The active-administrator check, email check, and insert share one serializable transaction with a bounded retry on write conflicts.
- `GET /users/vendedores-erp` returns distinct `Cliente.codigoVendedor` names in `pt-BR` order. The #57 contract includes `papel` in each occupied entry. The #59 implementation returns `usuario` as `{ id, nome, ativo, papel }` or `null` and filters out empty and whitespace-only names. The lookup uses the exact stored name.
- `POST /users` and `PATCH /users/{id}` use the existing Problem Details response with `codigo` for business errors. Request validation failures continue to include `errors` without `codigo`.
- The #57 contract defines and validates status and type pairs in `USER_PROBLEM_STATUS`, publishes the shared `UserBadRequest` component, and uses the shared validation error type. The #59 router reads status and type from the same map.
- The README documents how to run `pnpm db:create-admin` from a developer machine for hosted environments, including Railway staging and production.

## Resulting behavior

- The command exits with code 0 and reports the stored name and email after creating an active `ADMINISTRADOR` with `codigoVendedor: null`. An inactive administrator does not prevent a new account. An active administrator, an email already in use, or invalid configuration results in exit code 1. A conflict leaves existing accounts and credentials intact.
- Rerunning the command after a successful bootstrap reports `Já existe um administrador ativo. Crie os outros pela tela de usuários.` Unexpected failures point the operator to `DATABASE_URL` and PostgreSQL availability through a fixed message.
- An authenticated administrator receives 200 from the list, with `[]` when there are no synchronized names. A caller without a session receives 401, and an authenticated user in another role receives 403.
- `usuario` is the current occupant in any role, active or inactive, as confirmed by the PM in #57. An unoccupied name returns `null`. The existing unique field keeps the name occupied when a user leaves the salesperson role, so another assignment still returns `VENDEDOR_JA_LIGADO`.
- A supplied empty or whitespace-only `codigoVendedor` is treated as `null`. POST and PATCH return 400 `VENDEDOR_SEM_CODIGO` if the request would create or leave a `VENDEDOR` without a code. Omitting the field in PATCH preserves the stored code.

| HTTP status | `codigo`                | When it applies                                   |
| ----------- | ----------------------- | ------------------------------------------------- |
| 409         | `EMAIL_JA_CADASTRADO`   | The normalized email is already registered.       |
| 409         | `VENDEDOR_JA_LIGADO`    | Another user occupies the ERP name.               |
| 409         | `ULTIMO_ADMINISTRADOR`  | The change would leave no active administrator.   |
| 422         | `VENDEDOR_DESCONHECIDO` | The ERP name has no synchronized client.          |
| 400         | `VENDEDOR_SEM_CODIGO`   | The resulting salesperson would have no ERP name. |

## Impact

- The API follows the published OpenAPI contract. The 400 response can carry either the existing validation details or `VENDEDOR_SEM_CODIGO`. The frontend selects the message by `codigo` and can use `requestId` for correlation.
- Deployment uses the existing migration image, schema, indexes, and session and password mechanisms. Reverting the implementation removes the command, route, and added problem codes. Accounts created by the command remain valid.

### Handoff

| Task     | What to use                                                                                                                                                                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FRONT-12 | Populate the form from `GET /users/vendedores-erp`. Treat every non-null `usuario` as an occupied name, including inactive users and users in other roles. Use `codigo` for business messages and `errors` for field validation.                                             |
| QA-01    | After migrations, follow the README for bootstrap in Docker or from a developer machine for a hosted environment. Confirm sign-in and the rerun refusal, then check the list after a full ERP sync. Packaging the command into the deployed image is a follow-up suggestion. |

The PM can use the seeded manual check below to review the full load, linked salespeople, and coded 400 response for #59.

## Validations executed

Focused checks recorded during Refactor on 2026-12-07 with Node.js 22.23.5.

| Command                                                                                                                | Result                                                                |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `pnpm test src/modules/users`                                                                                          | 70 tests passed in 3 files, including the published OpenAPI examples. |
| `pnpm test:integration src/modules/users/users.integration.test.ts src/modules/users/create-admin.integration.test.ts` | 30 tests passed in 2 files with Docker.                               |
| `pnpm typecheck` and `pnpm lint`                                                                                       | Both exited with code 0.                                              |
| `pnpm test:architecture`                                                                                               | 3 tests passed in 1 file.                                             |
| `pnpm openapi:check` and `pnpm format:check`                                                                           | Both exited with code 0.                                              |
| `pnpm exec openspec validate add-first-administrator --strict --no-interactive`                                        | The change passed strict validation during the contract review.       |

During Green, the concurrent email conflict case passed three consecutive runs. The Refactor check with PostgreSQL unavailable confirmed exit code 1 and the fixed operator message.

Consolidation gates on 2026-12-07: `pnpm format:check` passed. `pnpm verify` passed with 77 test files and 1,310 tests, 3 architecture tests, and strict OpenSpec validation of 24 items. `pnpm test:coverage` reported 99.07% statements and 95.5% branches. `pnpm build` passed. `pnpm test:integration` passed 172 tests in 14 files.

Manual check on a migration-only database with synthetic ERP data: the command in the migration image created the administrator with exit code 0, sign-in returned 200, and the rerun exited with code 1 and the refusal message. After the client sync, the list returned two distinct names in order. After a salesperson was created, the matching item showed the occupant. The sync run ended as failed because the synthetic ERP returned no products, which the existing full-load guard refuses. The client load completed.

### Review consolidation (#59)

Run on 2026-12-08 with Node.js 24.22.1.

| Command                 | Result                                                                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`     | All matched files use Prettier code style.                                                                                                                                    |
| `pnpm verify`           | Typecheck and lint passed. 1,328 tests passed in 77 files, 3 architecture tests passed, and strict OpenSpec validation passed for 25 items. OpenAPI and skills checks passed. |
| `pnpm test:coverage`    | 1,328 tests passed. Coverage was 99.07% for statements (322/325) and 95.5% for branches (170/178).                                                                            |
| `pnpm build`            | Typecheck and TypeScript compilation exited with code 0.                                                                                                                      |
| `pnpm test:integration` | 179 tests passed in 14 files with Docker.                                                                                                                                     |
| `pnpm test:container`   | Skipped. The review fixes leave the images unchanged, and this check builds both images and starts a Docker stack.                                                            |

After the documentation edits, `pnpm spec:validate` passed for all 25 items and `pnpm format:check` passed.

The repeated manual check used a fresh database with migrations and the development seed. The fake ERP returned 5 clients, including one with `vendedor: ""`, 2 products, and 2 receivables. The full load finished with `SUCESSO` and read 5/2/2 items. The cycle record showed `OK` and `9 lidos`.

- `GET /users/vendedores-erp` showed Juliana Freitas and Patrícia Lins as linked, both with `usuario.papel: "VENDEDOR"`. The list excluded the blank ERP name.
- `POST /users` with `papel: "VENDEDOR"` and `codigoVendedor: ""` returned 400 `VENDEDOR_SEM_CODIGO`.
- `pnpm db:create-admin` against the seeded database reported `Já existe um administrador ativo. Crie os outros pela tela de usuários.` and exited with code 1. The `Usuario` table was identical before and after the command.

## Related artifacts

- [Proposal](../../openspec/changes/add-first-administrator/proposal.md)
- [User management specification](../../openspec/changes/add-first-administrator/specs/user-management/spec.md)
- [Design](../../openspec/changes/add-first-administrator/design.md)
- [Tasks](../../openspec/changes/add-first-administrator/tasks.md)
- ADR. Not applicable. The bootstrap applies an atomic guard to a single operational command using the existing PostgreSQL and authentication architecture. The ERP lookup exposes existing name ownership, and the new route and codes are additive within the user management contract. These decisions introduce no durable system boundary, dependency, infrastructure provider, or cross-cutting security or compatibility invariant. The local trade-offs are recorded in the design.

## Usage

1. Apply the existing migrations and follow the [README instructions](../../README.md#docker) for Docker or hosted environments to bootstrap the first administrator once. Supply `ADMIN_PASSWORD` from the environment.
2. Sign in with the new account. Create subsequent administrators through the user management screen.
3. After ERP synchronization, load the salesperson list in an administrator session. Send the selected `codigoVendedor` as stored when creating a salesperson.

## Implementation notes

- The command opens Prisma through `PrismaPg` without loading the application's ERP or session configuration. Normalization is shared with the user creation schema through `account-email.ts`.
- The unique constraints also protect concurrent user requests. Bootstrap retries serialization conflicts, including conflicts surfaced by the PostgreSQL adapter at commit, and returns an email conflict for a duplicate email.
- The list and write schemas preserve nonblank ERP names exactly, including surrounding whitespace, so a selected name matches its stored value. Whitespace is checked only to detect blank names and codes.
