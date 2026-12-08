## 1. SDD

- [x] 1.1 Write the proposal, the design, and the `user-management` delta spec.
- [x] 1.2 Run `openspec validate seed-second-salesperson --strict`.

## 2. Red

- [x] 2.1 Extend `src/modules/auth/seed.integration.test.ts` with Juliana signing in as a salesperson and owning seeded clients, and look Patrícia up by e-mail now that two salespeople exist; run it: 2 failed, 2 passed.

## 3. Green

- [x] 3.1 Add Juliana and two clients assigned to her in `prisma/seed.ts`; run the test again: 4 passed.

## 4. Refactor

- [x] 4.1 Review the change; the portfolio test now checks each salesperson code directly.

## 5. Consolidation

- [x] 5.1 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`, and `pnpm test:integration`, and record the results with the date (2026-12-07, all passed).
- [x] 5.2 Write `docs/changes/seed-second-salesperson.md` from `docs/templates/change.md` and evaluate whether an ADR is needed.
