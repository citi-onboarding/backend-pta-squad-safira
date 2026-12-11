---
title: ADR-0011
status: proposed
date: 2026-12-09
owners: [safiragomes]
tags: [contracts, orders, customers, triage, api]
supersedes: null
superseded_by: null
---

# 0011: One shared customer contract expiry rule that blocks order submission

## Context

The DistriLux answer to questions 3 and 4 (2026-12-08) requires the portal to block the order of a customer whose contract has expired and to warn the salesperson. The renewed contract registered in the portal releases submission with no other action. Four consumers need the same decision: the customer profile (`GET /clientes/{id}`), the order detail (`GET /pedidos/{id}`), order submission (`POST /pedidos/{id}/enviar`) and the document triage alert. These consumers live in three modules (customers, orders, triage), and modules must not import each other or the contracts module that owns contract registration.

The change also breaks the published contract of those consumers: two responses gain a required nullable field, `contratoVencidoEm`, and submission gains a new 422 refusal, `CONTRATO_VENCIDO`. Strict clients that reject unknown fields or unknown codes must be updated together with the server.

## Decision

Keep the customer-level rule in one pure function in `src/shared/contracts/expired-contract.ts`, next to the S3T01 notice-date rule. Given the end dates of a customer's contracts and today's business date in America/Recife, it returns the latest end date when every contract has ended, and null otherwise (no contract, a contract in force, or a registered renewal starting in the future). A contract with automatic renewal counts as ended after its `fim`; only a registered contract renews it.

Each consumer module reads the `Contrato` end dates through its own repository, with one query, and calls the shared function. No module imports the contracts module, and the rule is never re-implemented in a module.

Order submission checks the rule after the active-customer check and before the credit check. The check returns before any credit computation or BLOQUEADO_POR_CREDITO write. It never runs for an order already sent or found by reconciliation.

Publish the breaking contract first (PR #64) and merge the implementation (PR #65) into it before it reaches `develop`, so `develop` never documents a refusal the server does not make. The web client ships the banner, the disabled "Enviar" button and the `CONTRATO_VENCIDO` handling in the same delivery.

## Consequences

### Positive

- The profile, the order, the submission and the triage alert can never disagree about whether a customer's contract has expired.
- Module isolation is preserved: `app → modules → shared`, with no cross-module import.
- The submission refusal never leaves a credit block behind, so the order is ready to submit as soon as the renewal is registered.

### Negative

- Every consumer of `GET /clientes/{id}`, `GET /pedidos/{id}` and `POST /pedidos/{id}/enviar` must accept the new field and code; the web delivery is coupled to this release.
- Three repositories hold a similar one-line contract query. A change to the `Contrato` table must update all of them.
- A contract with automatic renewal blocks orders after `fim` until the Commercial team registers the renewed contract.

## Alternatives considered

### Boolean flag instead of a date

Rejected: the banner needs the expiry date, and a boolean would require a second request.

### Each module computes expiry on its own

Rejected: four copies of a date rule drift apart, especially at the Recife midnight boundary.

### Orders and customers import the contracts module

Rejected: it breaks module isolation enforced by the architecture tests.

### Treat automatic renewal as an implicit extension

Rejected by the PM on PR #64: the DistriLux answer says the Commercial team registers the renewal, and the S3T01 per-contract status already shows such a contract as Vencido after `fim`.

## References

- OpenSpec change: `openspec/changes/block-expired-contract-orders/`
- Change summary: `docs/changes/block-expired-contract-orders.md`
- Pull requests #64 (contract) and #65 (implementation)
- ADR-0005 (shared credit rule), ADR-0007 (idempotent order submission)
