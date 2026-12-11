---
title: ADR-0012
status: proposed
date: 2026-12-10
owners: [Luana Allatta Guerra]
tags: [contracts, notices, orders, api, modules]
supersedes: null
superseded_by: null
---

# 0012: Notices read contracts through the app and share the contract list item

## Context

E03 (US-022, US-017) gives the sales manager one list, `GET /avisos`, read by the portal and the app: the contract notices still to handle and the orders waiting for finance for more than one business day. The contract part must be exactly what `GET /contratos` shows for the same contracts at the same moment: the same notice status (`AVISAR`, `PRAZO_DE_AVISO_VENCIDO`), computed with the same clock and Recife calendar, in the same order and with the same fields. The task asks to reuse the contracts read and not recompute the status.

Modules must not import other modules, and `src/shared` must not import application layers. The notice status rules live in `ContractsService`. The order data lives in tables written by the orders module.

The change also breaks the published contract: every `ContractListItem` and `ContractDetail` gains the required nullable `avisoTratadoPorNome`. The web reads `GET /contratos` with a strict schema, so a backend released alone breaks the web contract list and dashboard notices.

## Decision

- The new `notices` module owns `GET /avisos`. For contracts it depends on its own port, `ContractNoticeSource` (`listContracts()`), and `src/app/create-app.ts` implements it with the same `ContractsService` instance the `/contratos` routes use. The notices service only filters that list (unhandled, `AVISAR` or `PRAZO_DE_AVISO_VENCIDO`) and keeps its order.
- `contractStatusSchema`, `contractListItemSchema`, and `clientReferenceSchema` live in `src/shared/contracts/contract-list-item.schemas.ts`. Both modules import them, so `ContractListItem` is one published component and a notice item is a contract list item by construction.
- The `notices` repository reads `Pedido` and the latest `HistoricoStatus` entry into `AGUARDANDO_FINANCEIRO` directly, without importing the orders module. An order without that entry is not listed.
- The web E03 change ships in the same release as the backend, which does not reach `develop` before it, as in ADR-0011.

Future changes must keep the notices read going through the contracts service (never a second status computation) and keep `ContractListItem` defined once in `src/shared/contracts/`.

## Consequences

### Positive

- The notices and the contract list cannot disagree on status, order, or fields.
- Module isolation holds: only the app knows both modules.
- One published `ContractListItem` for the web and the app.

### Negative

- `GET /avisos` reads every contract and filters in memory; fine for the current number of contracts, to revisit if it grows by orders of magnitude.
- The notices repository depends on the order tables and on every order flow recording its transitions into `AGUARDANDO_FINANCEIRO`.
- The web delivery is coupled to this release; the two PRs must be merged and deployed together, and rolled back together.

## Alternatives considered

### Put `GET /avisos` in the contracts module

Rejected: the contracts module would read orders, a concern that is not its own.

### Move the status rule to `src/shared` and recompute in `notices`

Rejected: it duplicates the read and the order of the contract list, which can drift; the task asks to reuse the contracts read.

### A second notice item schema in `notices`

Rejected: it can drift from `ContractListItem`, and the web would read two shapes for one contract.

### A small web PR first that only accepts the new field

Rejected by the requester: it decouples the deploys at the cost of one more PR, while the web E03 change is already in progress.

## References

- OpenSpec change: `openspec/changes/handle-contract-notices/`
- Change summary: `docs/changes/handle-contract-notices.md`
- ADR-0011 (shared contract expiry rule and coupled web delivery)
