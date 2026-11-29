# Proposal: Link a salesperson to the ERP salesperson name

## Why

The ERP has no salesperson code: its client `vendedor` field holds the salesperson's name (for example `Patrícia Lins`), and the portal stores it in `Cliente.codigoVendedor`. User management (BACK-01) accepts any text as a salesperson's `codigoVendedor`, so a name typed with another spelling links the salesperson to no client, and their portfolio is empty without any error (RN-08). The review of BACK-05 (pull request #19) raised it, and the squad manager decided to keep the name and validate it.

## What changes

- When an administrator creates a user with a salesperson code, or sets a new one, the code MUST be the salesperson name of at least one client in the portal, as the ERP writes it. Otherwise the system answers 422 and writes nothing.
- A user whose stored code no longer matches any client (the ERP renamed the salesperson) can still be updated in other fields; only a new code is checked.
- The development seed uses an ERP salesperson name (`Patrícia Lins`) for the salesperson and the sample clients, instead of `V01`.
- The specs call the link "the ERP salesperson name", stored in `codigoVendedor`.

## Impact

- Business: a salesperson can no longer be linked to a name that no client has, so a typo no longer empties the portfolio silently.
- API: `POST /users` and `PATCH /users/{id}` can answer 422; `openapi.json` is regenerated. No property is renamed.
- Database and migrations: none. `codigoVendedor` keeps its name and type.
- Security: none; the check reads only client salesperson names.
- Observability: none.
- Documentation: change summary in `docs/changes/`.

## In scope

- The check on create and update, the 422 answer, the seed, and unit, router, and integration tests.

## Non-goals

- A name-to-code table: the ERP has no code to map to, and the table would need the same manual upkeep when a name changes.
- A route that lists the ERP salespeople for the user form (FRONT-12, "Backlog se couber").
- Detecting salespeople whose name changed in the ERP after they were linked.
