---
change_id: seed-second-salesperson
date: 2026-12-07
status: in-progress
owners: [Safira Gomes]
tags: [seed, demo-data]
related_adrs: []
openspec_change: openspec/changes/seed-second-salesperson/
---

# Seed a second salesperson

## Objective

Let a demonstration sign in as two salespeople and see that each one has a portfolio of their own, while the portal has no screen to create users.

## Change made

`prisma/seed.ts` adds Juliana Freitas (`juliana@distrilux.test`, salesperson code `Juliana Freitas`) to its users and two fictitious clients, C9003 and C9004, whose ERP salesperson is `Juliana Freitas`. Both are upserted like the rest of the seed.

## Resulting behavior

- After `pnpm db:seed`, `juliana@distrilux.test` signs in with `SEED_PASSWORD` as a salesperson.
- Juliana's portfolio holds C9003 and C9004; Patrícia's keeps C9001 and C9002.
- A second run of the seed creates nothing new.

## Impact

No API, schema, or OpenAPI change. Web and mobile read the new user and clients through the existing routes.

## Validations executed

2026-12-07, Node 22.22:

- Red: `pnpm exec vitest run --config vitest.integration.config.ts src/modules/auth/seed.integration.test.ts`: 2 failed, 2 passed. Green: 4 passed.
- `pnpm format:check`: passed.
- `pnpm verify`: 1292 tests passed, typecheck and lint clean.
- `pnpm test:coverage`: 1292 passed, 99.07% statements, 95.5% branches.
- `pnpm build`: passed.
- `pnpm test:integration`: 155 passed.
- `openspec validate seed-second-salesperson --strict`: valid.

## Related artifacts

- Proposal: `openspec/changes/seed-second-salesperson/proposal.md`
- Specification: `openspec/changes/seed-second-salesperson/specs/user-management/spec.md`
- Design: `openspec/changes/seed-second-salesperson/design.md`
- Tasks: `openspec/changes/seed-second-salesperson/tasks.md`
- ADR: Not applicable (development data only).

## Usage

Run `pnpm db:seed` with `SEED_PASSWORD` set.

## Implementation notes

The new clients have no contracts, orders, or receivables.
