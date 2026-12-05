---
change_id: submit-orders-to-erp
date: 2026-12-03
status: in-progress
owners: [Gabriel Freitas de Albuquerque]
tags: [orders, erp, idempotency]
related_adrs: [ADR-0007]
openspec_change: openspec/changes/submit-orders-to-erp/
---

# Submit orders to the ERP (BACK-08)

## Objective

Submit authorized orders with bounded retries and a recoverable outcome while giving FRONT-05 a stable response contract.

## Change made

The orders module implements the published submit endpoint. The database changes an order only while the caller owns its send lease. The service reconciles uncertain sends before credit and price checks, and owns retries. The shared ERP client provides paginated order reads and bounds its calls by the common deadline.

A retry that becomes editable after reconciliation finds no matching order gets a fresh key. BACK-08 owns this decision. BACK-07 only accepts an optional replacement key and writes it atomically with its existing credit block and single history entry. Credit rules and callers that omit the key retain their behavior.

## Resulting behavior

- New, reconciled, and already-sent orders return the complete Order with numeroErp.
- Conflicts return the current status or the latest price and total confirmation data. A stale supplied total can return an empty item list.
- A pre-create technical failure restores the prior state and returns 503. An uncertain create returns 502. The ERP's refusal returns an editable draft and rotates the key, except after an inconclusive scan or a retried create attempt, when the order stays in ERRO_DE_ENVIO with the original key (Bia's review of PR #40, 2026-12-05).
- The item editor rejects writes while an order is sending or has an unresolved send error.

## Impact

FRONT-05 can use the published Order and Problem Details responses. Sync and submission share the ERP quota. This change requires no database migration and keeps the merged API contract intact.

## Validations executed

- Refactor focused tests (2026-12-03): 114 passed across the order submission service, order router, and ERP client.
- The five BACK-08 acceptance cases from the task brief map to the PostgreSQL tests in [orders-credit.integration.test.ts](../../src/modules/orders/orders-credit.integration.test.ts):
  1. Concurrent requests call the simulated ERP once — “calls the ERP once for two concurrent submissions”.
  2. Three timeouts leave ERRO_DE_ENVIO and the next request reuses the key — “reuses the submission key after three unconfirmed attempts”.
  3. An order created before the timeout is reconciled without another create — “reconciles an ERP order created before the timeout without sending again”.
  4. Updated prices are saved and stale confirmation is rejected — “stores changed prices and rejects a stale explicit confirmation”.
  5. A definitive 422 restores the draft and generates a new key — “rotates the key and restores the draft after an ERP 422 refusal”.
- Review regressions: 54 focused credit and submission tests passed. The PostgreSQL regression "stores one credit block and a new key after a failed send is reconciled" verifies the key, status and single history transition.
- Final review gates on 2026-12-03: `pnpm format:check`, `pnpm verify` (996 unit tests, 3 architecture tests, 17 strict OpenSpec validations), `pnpm test:coverage` (996 tests), `pnpm test:integration` (114 tests), `pnpm build`, and `pnpm test:container` (Node v22.23.2) all passed. Local gates used Node v26.13.1. Detailed evidence is in [tasks.md](../../openspec/changes/submit-orders-to-erp/tasks.md).

## Related artifacts

- [Proposal](../../openspec/changes/submit-orders-to-erp/proposal.md)
- [Design](../../openspec/changes/submit-orders-to-erp/design.md)
- [Specification](../../openspec/changes/submit-orders-to-erp/specs/order-submission/spec.md)
- [Tasks](../../openspec/changes/submit-orders-to-erp/tasks.md)
- [ADR-0007](../adr/0007-idempotent-order-submission.md)

## Usage

Call POST /pedidos/{id}/enviar with an authorized session and the optional totalConfirmadoCentavos. Use the stable codigo for errors and the returned novoTotalCentavos when price confirmation is required.

## Implementation notes

Two authenticated reads of the test ERP returned empty order pages on 2026-12-03, so the live sort order is still unknown. The simulated ERP tests establish reconciliation behavior with populated pages.
