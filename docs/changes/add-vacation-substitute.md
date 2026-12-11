---
change_id: add-vacation-substitute
date: 2026-12-10
status: in-progress
owners: [Gabriel Freitas de Albuquerque]
tags: [portfolio, access-control, substitutions]
related_adrs: [ADR-0012]
openspec_change: openspec/changes/add-vacation-substitute/
---

# Vacation substitute (S3T18)

## Objective

Keep a salesperson's clients served during vacations: the sales manager names a substitute who sees and serves that portfolio for a defined period (question 7).

## Change made

- New `Substituicao` table (additive migration `20261210052907_add_vacation_substitute`).
- New `substitutions` module with `GET /substituicoes`, `GET /substituicoes/vendedores`, `POST /substituicoes`, and `POST /substituicoes/{id}/encerrar`, for the sales manager only. The checks and the insert run under an advisory lock of the covered salesperson.
- The session user carries `codigosVendedor` (own code plus the codes covered today), read with the user on every protected request. Customers, orders, churn risk, and triage filter by that list (ADR-0012).
- `GET /auth/me` returns `substituicoesEmVigor`. The sign-in answer does not change.
- API descriptions of the client, order, and churn-risk routes mention the covered portfolios.

## Resulting behavior

- From the first to the last day, both included (America/Recife), the substitute finds the covered clients, opens their profiles, lists, opens, reads, changes, and sends their orders, and sees and records their churn risks.
- The day before, the day after, and after the manager ends the substitution, those clients are not found and their orders answer 404.
- The salesperson on vacation keeps their own portfolio.
- Coverage is not passed on, and a substitute still cannot filter lists by salesperson.
- An order the substitute opens has the substitute as creator and stays in the client's portfolio.
- Overlapping substitutions of the same covered salesperson answer 409, also when sent at the same time.
- A salesperson without substitutions behaves as before.
- A listed substitution that gives no coverage has `situacao` `SEM_EFEITO` and its cause in `motivoSemEfeito`. The session and the list decide this with the same function, `src/shared/substitutions/coverage.ts`. It can still be ended, and until then it keeps refusing an overlapping substitution of the same salesperson.

## Impact

- API: four new operations and one new property in `GET /auth/me`. A web client that validates that answer strictly must accept `substituicoesEmVigor`. A client that validates the substitution item strictly must accept `motivoSemEfeito` and the `SEM_EFEITO` value.
- Database: one new table. The previous version of the API runs against the new schema.
- Security: widens which clients a salesperson can read and write, for the period only. A new query that shows clients must apply the portfolio filter.
- Performance: every protected request also reads the user's substitutions in force.

## Validations executed

On `feat/vacationSubstitute` at `03f9096`, on 2026-12-10:

- `pnpm format:check`: passed.
- `pnpm verify`: passed. Typecheck and lint clean, 97 files and 1805 unit tests, 3 architecture tests, OpenSpec 31 of 31 valid, OpenAPI and skills checks clean.
- `pnpm test:coverage`: passed, 1805 tests; `src/shared` at 97.8% statements, 94.75% branches, 96.57% functions, 98.36% lines.
- `pnpm build`: passed.
- `openspec validate add-vacation-substitute --strict`: valid.
- `pnpm test:integration`: passed at `c43481b`, 18 files and 247 tests.
- `pnpm test:container`: passed ("Production container smoke test passed."), applying the 6 migrations, including `20261210052907_add_vacation_substitute`.

On `feat/substitutionNoEffect`, on 2026-12-11, for `SEM_EFEITO` and `motivoSemEfeito`: `pnpm format:check`, `pnpm verify` (1987 unit tests, 3 architecture tests, OpenSpec 33 of 33 valid), `pnpm test:coverage`, `pnpm test:integration` (19 files and 274 tests), and `pnpm build` passed.

## Related artifacts

- [Proposal](../../openspec/changes/add-vacation-substitute/proposal.md)
- [Design](../../openspec/changes/add-vacation-substitute/design.md)
- [Tasks](../../openspec/changes/add-vacation-substitute/tasks.md)
- Specs: [vacation-substitutes](../../openspec/changes/add-vacation-substitute/specs/vacation-substitutes/spec.md), [access-control](../../openspec/changes/add-vacation-substitute/specs/access-control/spec.md)
- [ADR-0012](../adr/0012-portfolio-as-salesperson-codes-resolved-with-the-session.md)

## Usage

The sales manager signs in, reads `GET /substituicoes/vendedores`, and sends `POST /substituicoes` with `vendedorId`, `substitutoId`, `inicio`, and `fim`. The substitute needs to do nothing: the access starts on the first day, on their next request.

## Implementation notes

- Deploy needs `pnpm db:migrate:deploy`. The seed creates no substitution.
- The provisional decisions to confirm with the project manager are listed in the design.
- A substitute stops seeing the orders they opened for covered clients after the period.
