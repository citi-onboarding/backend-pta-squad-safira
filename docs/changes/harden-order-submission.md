---
change_id: harden-order-submission
date: 2026-12-10
status: in-progress
owners: [biaholandac]
tags: [orders, erp, idempotency, qa-01, s3t17]
related_adrs: [ADR-0007]
openspec_change: openspec/changes/harden-order-submission/
---

# Harden order submission (QA-01, S3T17)

## Objective

Make `POST /pedidos/{id}/enviar` pace its ERP create retries and answer a contended submission by the status actually saved.

## Change made

Specified, not implemented yet:

- One wait calculation in `src/shared/erp/` for the ERP reads and the order create retries, with the wait injected into `OrdersService`.
- The answer after a second lock failure, and in the check right after the lock, follows the saved status.
- The decision of who may take the lock moves from the repository to the service, with no behavior change.

## Resulting behavior

- Without `Retry-After`, after no answer, an unavailable ERP or the usage limit (429), the second create attempt waits 500 ms and the third 1000 ms. A wait that would pass the two-minute deadline ends the send, and the history counts only the attempts made.
- A contended submission answers 200 for ENVIADO_AO_ERP, 409 `ENVIO_NAO_PERMITIDO` for the finance statuses, 409 `JA_EM_ENVIO` for ENVIANDO, and 500 for an order still in RASCUNHO, BLOQUEADO_POR_CREDITO or ERRO_DE_ENVIO.

## Impact

No contract, migration or permission change. A failing submission can take up to 1.5 s longer.

## Validations executed

SDD phase only: `pnpm spec:validate`. Tests, typecheck and the other gates run in Consolidation.

## Related artifacts

- [Proposal](../../openspec/changes/harden-order-submission/proposal.md)
- [Design](../../openspec/changes/harden-order-submission/design.md)
- [Tasks](../../openspec/changes/harden-order-submission/tasks.md)
- Spec: `order-submission`
- [ADR-0007](../adr/0007-idempotent-order-submission.md)

## Usage

Not applicable.

## Implementation notes

- The 500 for a disputed lock was decided without consulting the PM because of the tight deadline; it can be revisited.
- Follow-up: ADR-0007 still says a second lock failure answers `JA_EM_ENVIO`.
- Known limitation, left as a follow-up: three other callers of `submissionConflict` (`finish`, the catch of `PedidoNaoEstaEnviandoError` and `createOrderInErp`) can still answer `JA_EM_ENVIO` with `statusPedido: ENVIANDO` for an order saved in another status. It happens only after the request lost its lock, which takes more than three minutes while the deadline is two. Proposal: apply the same status table to them.
