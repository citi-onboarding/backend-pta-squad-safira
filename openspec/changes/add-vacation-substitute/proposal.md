## Why

When a salesperson goes on vacation, nobody else can see or serve their clients, because the portfolio is the salesperson's own ERP code (RN-08). DistriLux answered (question 7) that the sales team names a substitute: each client has a main salesperson and may have a substitute with access during a defined period. The permanent redistribution of someone who leaves is already done in the ERP, which the synchronization reads, so only the temporary substitute is missing.

## What Changes

- The sales manager (GERENTE) names who covers whom and for how long: `GET /substituicoes`, `GET /substituicoes/vendedores`, `POST /substituicoes`, and `POST /substituicoes/{id}/encerrar`.
- While a substitution is in force, the substitute sees and serves the clients of the covered salesperson: client search and profile, orders (list, open, read, change, send), the churn-risk list and contact record, and the triage portfolio flag.
- `GET /auth/me` also returns `substituicoesEmVigor`, the portfolios the signed-in user covers today. `POST /auth/login` does not change.
- The salesperson on vacation keeps access to their own portfolio.
- Two pull requests: the contract first (schemas, OpenAPI, contract tests), then the implementation with its migration.

## Capabilities

### New Capabilities

- `vacation-substitutes`: naming, listing, and ending substitutions, and what a substitute can do while one is in force.

### Modified Capabilities

- `access-control`: a salesperson's portfolio is their own code plus the codes they cover today, and the current user answer reports the substitutions in force.

## Impact

- Business: clients keep being served during vacations. The substitute covers the whole portfolio of the covered salesperson.
- API: four new operations, and a new property in the `GET /auth/me` answer. No existing property changes.
- Database: one additive migration with the `Substituicao` table (second pull request). Applied migrations are not changed.
- Security: this widens which clients a salesperson can read and write. The portfolio is still decided by the server from the session and the database on every request, so ending a substitution takes effect on the next request. Only the sales manager manages substitutions.
- Observability: no new log lines. Bodies and personal data are not logged.
- Documentation: change summary in `docs/changes/add-vacation-substitute.md` at consolidation.

## In scope

- Contract pull request: Zod schemas, OpenAPI registration, contract tests, and the regenerated `openapi.json`.
- Implementation pull request: migration, session portfolio, the `substitutions` module, the portfolio filter of every module that applies it, and unit, route, and integration tests.

## Non-goals

- Notifying the substitute.
- A substitute for one client at a time.
- The sales dashboard and the mobile app.
- Moving clients or orders between salespeople.
- The portal screens.
