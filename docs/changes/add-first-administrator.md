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
- `GET /users/vendedores-erp` returns distinct `Cliente.codigoVendedor` names in `pt-BR` order. Each item has `codigoVendedor` and `usuario`, either `{ id, nome, ativo }` or `null`. The lookup uses the exact stored name.
- `POST /users` and `PATCH /users/{id}` use the existing Problem Details response with `codigo` for business errors. Request validation failures continue to include `errors` without `codigo`.

## Resulting behavior

- The command exits with code 0 and reports the stored name and email after creating an active `ADMINISTRADOR` with `codigoVendedor: null`. An inactive administrator does not prevent a new account. An active administrator, an email already in use, or invalid configuration results in exit code 1. A conflict leaves existing accounts and credentials intact.
- Rerunning the command after a successful bootstrap reports `Já existe um administrador ativo. Crie os outros pela tela de usuários.` Unexpected failures point the operator to `DATABASE_URL` and PostgreSQL availability through a fixed message.
- An authenticated administrator receives 200 from the list, with `[]` when there are no synchronized names. A caller without a session receives 401, and an authenticated user in another role receives 403.
- `usuario` is the current occupant in any role, active or inactive. An unoccupied name returns `null`. The existing unique field keeps the name occupied when a user leaves the salesperson role, so another assignment still returns `VENDEDOR_JA_LIGADO`. Decision recorded as “decidido sem consulta da PM devido ao prazo apertado; pode ser revisto”.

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

| Task     | What to use                                                                                                                                                                                                                      |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FRONT-12 | Populate the form from `GET /users/vendedores-erp`. Treat every non-null `usuario` as an occupied name, including inactive users and users in other roles. Use `codigo` for business messages and `errors` for field validation. |
| QA-01    | Apply migrations, bootstrap the account in the migration image, confirm sign-in and the rerun refusal, then check the list after synchronization and salesperson creation.                                                       |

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

## Related artifacts

- [Proposal](../../openspec/changes/add-first-administrator/proposal.md)
- [User management specification](../../openspec/changes/add-first-administrator/specs/user-management/spec.md)
- [Design](../../openspec/changes/add-first-administrator/design.md)
- [Tasks](../../openspec/changes/add-first-administrator/tasks.md)
- ADR. Not applicable. The bootstrap applies an atomic guard to a single operational command using the existing PostgreSQL and authentication architecture. The ERP lookup exposes existing name ownership, and the new route and codes are additive within the user management contract. These decisions introduce no durable system boundary, dependency, infrastructure provider, or cross-cutting security or compatibility invariant. The local trade-offs are recorded in the design.

## Usage

1. Apply the existing migrations and follow the [Docker instructions](../../README.md#docker) to bootstrap the first administrator once. Supply `ADMIN_PASSWORD` from the environment.
2. Sign in with the new account. Create subsequent administrators through the user management screen.
3. After ERP synchronization, load the salesperson list in an administrator session. Send the selected `codigoVendedor` as stored when creating a salesperson.

## Implementation notes

- The command opens Prisma through `PrismaPg` without loading the application's ERP or session configuration. Normalization is shared with the user creation schema through `account-email.ts`.
- The unique constraints also protect concurrent user requests. Bootstrap retries serialization conflicts, including conflicts surfaced by the PostgreSQL adapter at commit, and returns an email conflict for a duplicate email.
- An ERP name with leading or trailing whitespace can appear available and return HTTP 422 on creation. The list returns the stored name verbatim, and the write schemas trim it. This can also cause two names that differ only in surrounding whitespace to be confused. Normalize salesperson names during ERP synchronization in a separate change to the `sync` module.
