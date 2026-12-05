## 1. SDD

- [x] 1.1 Write the proposal, the design, and the `backend-foundation` delta spec.
- [x] 1.2 Run `openspec validate expose-server-clock --strict`.

## 2. Red

- [x] 2.1 Developer writes the test "lets the portal read the server's clock in the Date header" in `src/app/create-app.test.ts` and runs it: 1 failed, 9 passed.

## 3. Green

- [x] 3.1 Expose `Date` in the CORS configuration of `src/app/create-app.ts`; run the test again: 10 passed.

## 4. Refactor

- [x] 4.1 Review the change; nothing to refactor in a one-line configuration.

## 5. Consolidation

- [x] 5.1 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, and `pnpm build`, and record the results with the date.
- [x] 5.2 Write `docs/changes/expose-server-clock.md` from `docs/templates/change.md` and evaluate whether an ADR is needed.
