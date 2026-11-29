---
change_id: link-salesperson-to-erp-name
date: 2026-11-29
status: shipped
owners: [safiragomes]
tags: [users, portfolio, erp]
related_adrs: []
openspec_change: openspec/changes/archive/2026-11-29-link-salesperson-to-erp-name/
---

# Link a salesperson to the ERP salesperson name

## Objective

The ERP has no salesperson code; it writes the salesperson's name in each client. User management accepted any text as a salesperson's `codigoVendedor`, so a different spelling left the salesperson with an empty portfolio and no error (RN-08). This change accepts only a name that a synchronized client has.

## Change made

- `users.service.ts`: on create, and on update when the salesperson code changes, the service asks the repository whether a client has that salesperson and throws `UnknownSalespersonError` when none has. The checks keep their order: missing code (400), code of another user (409), then unknown name (422).
- `users.repository.ts`: `hasClientsOfSalesperson(name)` reads `Cliente` by `codigoVendedor` with Prisma; the `users` module imports no other module.
- `users.router.ts` and `users.openapi.ts`: `UnknownSalespersonError` becomes 422 on `POST /users` and `PATCH /users/{id}`, documented in `openapi.json` (the 409 of `PATCH /users/{id}`, which was missing from the contract, is documented too).
- `prisma/seed.ts`: the seeded salesperson and sample clients use `Patrícia Lins` instead of `V01`.

## Resulting behavior

- Creating a user with a salesperson code that no synchronized client has answers 422 and creates nothing.
- Changing a user's salesperson code to such a name answers 422 and changes nothing.
- A stored code that is not being changed is not checked, so a salesperson renamed in the ERP can still be edited, deactivated, or given the new name.
- Users without a salesperson code are not checked.

## Impact

- API: additive; a new 422 answer on two routes. No property renamed, no migration.
- A salesperson can be created only after the first client sync, which runs when the API starts.
- When the ERP renames a salesperson, their portfolio stays empty until an administrator sets the new name (design, Risks).

## Validations executed

- Red: `pnpm exec vitest run src/modules/users` → 2 failed (an unknown name was accepted; the router test file failed to load without `UnknownSalespersonError`). PostgreSQL: the route answered 201 instead of 422, and the seeded salesperson code was `V01`.
- Green: `pnpm exec vitest run src/modules/users` → 2 files, 52 tests passed; users and auth with PostgreSQL → 3 files, 19 tests passed.
- `pnpm format:check`: passed.
- `pnpm verify` (typecheck, lint, tests, architecture, `openapi:check`, `openspec validate --all --strict`, skills): 27 files, 323 tests passed; OpenSpec 7 passed.
- `pnpm test:coverage`: passed. `pnpm build`: passed.
- `pnpm test:integration`: 4 files, 30 tests passed.
- `openspec validate link-salesperson-to-erp-name --strict`: valid.

## Related artifacts

- Proposal: `openspec/changes/archive/2026-11-29-link-salesperson-to-erp-name/proposal.md`
- Specification: `openspec/changes/archive/2026-11-29-link-salesperson-to-erp-name/specs/user-management/spec.md`
- Design: `openspec/changes/archive/2026-11-29-link-salesperson-to-erp-name/design.md`
- Tasks: `openspec/changes/archive/2026-11-29-link-salesperson-to-erp-name/tasks.md`
- ADR: Not applicable (a local validation rule).

## Usage

- Set a salesperson's `codigoVendedor` to their name exactly as the ERP writes it in their clients, for example `Patrícia Lins`.

## Implementation notes

- The comparison is exact (case and accents included), like the portfolio filter of BACK-05. A list of ERP salespeople for the user form is left to FRONT-12.
