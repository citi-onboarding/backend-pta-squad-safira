## 1. SDD

- [x] 1.1 Write the proposal, the `backend-foundation` delta spec, and this design from the BACK-05 review (pull request #19).
- [x] 1.2 Run `openspec validate redact-database-error-logs --strict`.

## 2. Red

- [x] 2.1 Developer writes the failing tests: `loggableError` for a Prisma validation error carrying a CNPJ (no message, no value, type and stack frames kept), for a known request error (code kept), and for a plain `Error` (unchanged); `problemHandler` logs a Prisma error without the value and still answers the generic 500.
- [x] 2.2 Run the tests and confirm they fail for the expected reason: `loggable-error.test.ts` fails to load because `loggable-error.ts` does not exist, and `problem.test.ts` fails because the logged error, as pino writes it, has `11222333000181` in its message and stack.

## 3. Green

- [x] 3.1 Add `loggableError` to `src/shared/logging/loggable-error.ts`.
- [x] 3.2 Log `{ err: loggableError(error) }` in `problemHandler`, in the synchronization `onError` of `create-app.ts`, and in the shutdown error of `server.ts`.

## 4. Refactor

- [x] 4.1 Read the code of a known request error and of an initialization error directly, with a test for the initialization error, and keep every test green.

## 5. Consolidation

- [x] 5.1 Write `docs/changes/redact-database-error-logs.md` from the template.
- [x] 5.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, and `pnpm build`.
