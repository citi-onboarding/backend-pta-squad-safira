## Context

See proposal.md - Why. `prisma/seed.ts` upserts every row on a unique key, so adding entries to its `users` and `clientes` lists is enough.

## Goals / Non-Goals

**Goals:** a second salesperson who signs in and owns clients that the first salesperson does not.

**Non-Goals:** realistic demonstration data for every screen; the new clients have no contracts or orders.

## Decisions

- **Add entries to the existing seed lists** instead of a second seed script. The seed keeps one entry point and one idempotency rule. Rejected: a separate demo script (a second command to remember and keep in sync).
- **Salesperson code `Juliana Freitas`**, the ERP salesperson name already used by the order tests, so the seeded data and the tests describe the same salesperson.

## Risks / Trade-offs

- [The seed runs against a deployed demo database] → Upserts only add or update the seeded keys; no row is deleted.

## Migration Plan

Run `pnpm db:seed` against the target database. Rollback is not needed for development data; the rows can stay.
