---
title: ADR-012
status: proposed
date: 2026-12-10
owners: [Gabriel Freitas de Albuquerque]
tags: [security, access-control, portfolio]
supersedes: null
superseded_by: null
---

# 0012: The portfolio is a list of salesperson codes resolved with the session

## Context

RN-08 limits a salesperson to the clients whose `codigoVendedor` is theirs, and customers, orders, churn risk, and triage apply that rule. A vacation substitute (question 7) must, for a defined period, also see and serve the clients of another salesperson, and lose that access as soon as the period is over or the sales manager ends it.

## Decision

The session user carries `codigosVendedor`: their own code first, then the codes they cover today (America/Recife). It is resolved from the database on every protected request, in the same call that reads the user.

Every client filter and every single-client check uses "the client's code is in the list". Database queries take the condition from the shared portfolio filter, never from the user's own `codigoVendedor`. A salesperson with an empty list has no portfolio. Coverage is not transitive.

## Consequences

### Positive

- Access starts and ends on the next request, with no job, cache, or sign-out.
- One rule serves every module, and a future source of portfolios only has to extend the list.
- The ERP data is not touched: the synchronization keeps owning `codigoVendedor`.

### Negative

- Every protected request also reads the substitutions of the user, through the `(substitutoId, inicio, fim)` index.
- A new query that shows clients must apply the portfolio filter, and needs a test with a covered client and one outside the list.
- Order visibility follows the client's portfolio, so a substitute stops seeing the orders they opened for covered clients.

## Alternatives considered

### Rewrite the clients' salesperson code

The synchronization would overwrite it, and the salesperson on vacation would lose the portfolio.

### A separate substitution check next to each query

Each query would have to remember a second rule, and one that forgot it would differ silently from the others.

### Keep the codes in the session token

The access would survive the end of a substitution until the token was renewed.

## References

- `openspec/changes/add-vacation-substitute/`
- `docs/changes/add-vacation-substitute.md`
