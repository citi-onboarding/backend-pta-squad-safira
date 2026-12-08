## Why

The development seed creates one salesperson, Patrícia, who owns every seeded client. A demonstration of the portal cannot show that each salesperson sees only their own portfolio, and the portal has no screen yet to create a second salesperson, so the client asked for a second seeded salesperson, Juliana.

## What Changes

- The seed creates a second salesperson, Juliana Freitas (`juliana@distrilux.test`), with the same `SEED_PASSWORD` as the other seeded users.
- The seed creates two fictitious clients whose ERP salesperson is `Juliana Freitas`, so her portfolio is not empty and differs from Patrícia's.
- The seed stays idempotent: a second run creates nothing new.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `user-management`: the development seed creates five users, two of them salespeople with separate portfolios.

## Impact

- **Business:** a demonstration can sign in as either salesperson and see a different portfolio.
- **API:** none; no route, schema, or OpenAPI change.
- **Security:** the new user reads its password only from `SEED_PASSWORD`, like the other seeded users; no default password.
- **Database migration:** none; the seed writes rows through the existing schema.
- **Observability:** none.
- **Documentation:** this change and its summary in `docs/changes/seed-second-salesperson.md`.
- **Clients:** none; web and mobile read the new user and clients through the existing routes.

### In scope

- One more seeded salesperson and two seeded clients assigned to her.

### Out of scope

- A screen or route to create users from the portal.
- Seeded contracts, orders, or receivables for the new clients.
