# Design: Vacation substitute

## Context

- RN-08: a salesperson accesses the clients whose `Cliente.codigoVendedor` equals their own `codigoVendedor`. The code comes from the ERP and is unique among portal users.
- The portfolio is applied in `src/shared/http/require-role.ts` and used by customers, orders, churn risk, and triage.
- The session user is read from the database on every protected request.
- "Today" is the calendar date in America/Recife (`src/shared/credit/business-date.ts`).

## Goals / Non-Goals

Goals: temporary access to a whole portfolio, decided by the sales manager, with one rule applied the same way everywhere. Non-goals: notification, substitution per client, dashboard, mobile app.

## Decisions

### The portfolio is a list of codes

The session user carries `codigosVendedor`: their own code first, when they have one, then the codes covered today, without repetition. The list filter and the single-client check use "is in the list". A salesperson with an empty list has no portfolio, as a salesperson without a code does today.

Rejected: writing the substitute's code on the clients. The synchronization would overwrite it, and the main salesperson would lose the portfolio.

Rejected: a separate check next to each query. Every query that filters by portfolio would need to remember it.

### Coverage is read with the session

The session lookup reads the substitutions in force in the same call that reads the user, so access starts and ends on the next request, with no job or cache. The authentication module reads the table itself and does not import the substitutions module.

A substitution is in force when `inicio <= today <= fim`, it has not been ended, and the covered user is still an active salesperson with a code.

Coverage is not transitive: only the salespeople named for the substitute count.

### Ending keeps the record

Ending writes `encerradaEm`. Rows are never deleted, and every foreign key uses `onDelete: Restrict`.

### Overlap

Two substitutions of the same covered salesperson that have not been ended MUST NOT share a day. The check and the insert run in one transaction under an advisory lock keyed by the covered salesperson, so two simultaneous requests cannot both pass. Other overlaps are allowed.

Rejected: a PostgreSQL exclusion constraint. It needs the `btree_gist` extension, which the deployed database may not allow.

### HTTP contract

- `GET /substituicoes` → 200 `{ itens }`: substitutions not ended with `fim >= today`, ordered by `inicio` and then the covered salesperson's name. `situacao` is `SEM_EFEITO` when the substitution gives no coverage (decision 7), otherwise `EM_VIGOR` when `inicio <= today` and `AGENDADA` when it is later.
- `GET /substituicoes/vendedores` → 200 `[{ id, nome, codigoVendedor }]`: active salespeople with a code, by name.
- `POST /substituicoes`, strict body `{ vendedorId, substitutoId, inicio, fim }` → 201 the item. Checks, in order: 400 shape, 422 `VENDEDOR_INVALIDO`, 422 `MESMO_VENDEDOR`, 422 `PERIODO_INVALIDO`, 409 `SUBSTITUICAO_SOBREPOSTA`.
- `POST /substituicoes/{id}/encerrar` → 204; 400 malformed id; 404 unknown; 409 `SUBSTITUICAO_ENCERRADA` when already ended or `fim < today`.
- `GET /auth/me` → `{ id, nome, papel, substituicoesEmVigor }`, with `{ id, vendedorNome, codigoVendedor, fim }` per portfolio covered today, by salesperson name. The list is empty for who covers nobody and for other roles. `POST /auth/login` keeps `{ id, nome, papel }`, so the two answers use different schemas.

Problems follow the order routes: RFC 9457 with a `codigo` member and a `detail` in English.

### Compatibility and migration

Existing properties do not change. `GET /auth/me` gains a property, so the contract of the web client must accept it. The migration only adds a table, so the previous version of the API keeps working against the new database.

### Architecture decision record

The portfolio rule changes in every module that shows clients, so the decision is recorded in `docs/adr/0012-portfolio-as-salesperson-codes-resolved-with-the-session.md`.

## Risks / Trade-offs

- A mistake in a filter shows a salesperson clients that are not theirs. Each place that applies the portfolio has tests for a covered client and for a client outside both codes.
- The substitute loses sight of the orders they created for covered clients after the period, because order visibility follows the client's portfolio (RN-08).

## Migration Plan

Deploy applies the new migration. Rolling back the application leaves an unused table.

## Open Questions

None block the implementation. The points below are provisional.

## Decisões provisórias para a Safira

1. The substitute covers the whole portfolio of the covered salesperson, not client by client.
2. A new substitution cannot start before today (America/Recife).
3. A substitution gives access only while the covered user is still an active salesperson with a code.
4. An order opened by the substitute has the substitute as `vendedorId`; after the period the substitute no longer sees it.
5. The sales manager has no access to `/users`, so `GET /substituicoes/vendedores` lists the salespeople to choose from.
6. Only overlaps of the same covered salesperson are refused. The same person may cover several salespeople, and a substitute may also be on vacation; coverage is not passed on.
7. A listed substitution stays listed even if one of its users later loses the salesperson role or code, so the manager can still end it. For that case `codigoVendedor` in the item is nullable, and `situacao` is `SEM_EFEITO`, whatever the dates, when the session would give no coverage: the covered user is not an active salesperson with a code, or the substitute is not an active salesperson (a substitute needs no code of their own). The item carries the cause in `motivoSemEfeito`, for the screen to explain it, null otherwise; with more than one cause the first wins, in this order: `VENDEDOR_INATIVO`, `VENDEDOR_NAO_E_VENDEDOR`, `VENDEDOR_SEM_CODIGO`, `SUBSTITUTO_INATIVO`, `SUBSTITUTO_NAO_E_VENDEDOR`. The session lookup and the list use the same function, which returns the cause, so they cannot diverge. The database refuses a salesperson without a code (`Usuario_vendedor_tem_codigo`), so the covered user only loses the code by also leaving the role. The manager then needs to read that the user is no longer a salesperson, so `VENDEDOR_NAO_E_VENDEDOR` comes first, and `VENDEDOR_SEM_CODIGO` stays as a defense (PM review, 11/12).
8. A substitution that has not started can be ended.
9. A substitute who is no longer a salesperson covers nothing.
