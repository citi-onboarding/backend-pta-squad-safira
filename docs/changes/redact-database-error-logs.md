---
change_id: redact-database-error-logs
date: 2026-11-29
status: shipped
owners: [safiragomes]
tags: [logging, security, database]
related_adrs: []
openspec_change: openspec/changes/archive/2026-11-29-redact-database-error-logs/
---

# Keep query values out of database error logs

## Objective

A database client error repeats the failing query, with its values, in its message and stack, and the service logged unexpected errors whole. A failed search could write a CNPJ or a search term to the logs. This change logs database errors without their message or query values. The review of BACK-05 (pull request #19) raised it.

## Change made

- `src/shared/logging/loggable-error.ts`: `loggableError(error)` returns what to log under `err`. For a Prisma client error (validation, known request, unknown request, initialization, or Rust panic) it returns the error type, the Prisma error code when there is one (`code` of a known request error, `errorCode` of an initialization error), and only the stack frames. Any other error is returned unchanged.
- `problemHandler`, the ERP synchronization `onError` in `create-app.ts`, and the shutdown error in `server.ts` log `{ err: loggableError(error) }`.

## Resulting behavior

- A request that fails with a database error still answers the generic 500 problem; its log line has the error type, the code, and the stack frames, and no message or query value.
- A failed synchronization run that ends with a database error is logged the same way.
- An error that is not a database error is logged as before, with its message.

## Impact

- API: none. No route, status, or problem body changes; `openapi.json` does not change.
- Database: none.
- Security: search terms, CNPJs, and other query values no longer reach the logs through database errors.
- Operations: database error lines lose the message. The type, code, stack frames, and request id still locate the failure.

## Validations executed

- Red: `pnpm exec vitest run src/shared/logging/loggable-error.test.ts src/shared/http/problem.test.ts` → `loggable-error.test.ts` failed to load (the module did not exist), and the problem handler test failed because the logged error, as pino writes it, had `11222333000181` in its message and stack. In the refactor, the initialization error test failed first because `P1001` was not logged.
- Green and Refactor: the same command → 2 files, 13 tests passed.
- `pnpm format:check`: passed.
- `pnpm verify` (typecheck, lint, tests, architecture, OpenSpec, OpenAPI check, skills): 44 files, 616 tests passed.
- `pnpm test:coverage`: passed, 99.6% statements and 100% lines overall.
- `pnpm build`: passed.
- `openspec validate redact-database-error-logs --strict`: valid.
- `pnpm test:integration`: not applicable; no database behavior changes.

## Related artifacts

- Proposal: `openspec/changes/archive/2026-11-29-redact-database-error-logs/proposal.md`
- Specification: `openspec/changes/archive/2026-11-29-redact-database-error-logs/specs/backend-foundation/spec.md`
- Design: `openspec/changes/archive/2026-11-29-redact-database-error-logs/design.md`
- Tasks: `openspec/changes/archive/2026-11-29-redact-database-error-logs/tasks.md`
- ADR: Not applicable (a local logging rule).

## Usage

Not applicable. Log an error that may come from the database with `{ err: loggableError(error) }`.

## Implementation notes

- A new Prisma client error class would be logged whole until added to the list in `loggable-error.ts`.
