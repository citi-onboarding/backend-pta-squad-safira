---
title: ADR-0006
status: proposed
date: 2026-12-03
owners: [Gabriel Freitas de Albuquerque]
tags: [orders, erp, idempotency, reconciliation]
supersedes: null
superseded_by: null
---

# 0006: Idempotent order submission and reconciliation

## Context

A portal request or ERP response can time out after the ERP creates an order. RN-07 requires the portal to avoid duplicate submissions across retries and concurrent requests. The ERP read quota is shared with sync.

## Decision

- Acquire the local send lease conditionally and record the previous status in the history. A lease can be resumed after three minutes. Each invocation has a two-minute deadline propagated to ERP reads and creates. Any final write checks the lease timestamp.
- Use the same stored submission key as the ERP idempotency key and send the portal order ID as referenciaPortal. The caller retries up to three eligible failures; the ERP client issues one create per call.
- Reconcile an uncertain or stale send before checking credit, refreshing prices, or sending again. Scan at most five pages of 50 orders and match referenciaPortal. Finding the order completes the local record without another create. Repeating a successful request returns the saved full order and ERP number.
- Restore the previous status after technical failures before calling ERP create and return 503. After create, an uncertain outcome is recorded as ERRO_DE_ENVIO and returns 502. A definitive ERP 422 returns the order to RASCUNHO with a new key. Credit blocking remains owned by BACK-07.
- Keep APROVADO excluded from the lock until US-008 adds the finance approval flow.
- The ERP documentation does not guarantee the ordering of GET /v1/pedidos. The implementation scans returned pages in ascending page number and assumes no sort key or sort direction. On 2026-12-03, two authenticated reads of pages 1 and 2 with tamanho=10 succeeded in the test ERP. Both returned zero orders. The sample cannot establish ordering within a page or across the page boundary.

Acceptance is reserved for the PM.

- The per-submission request budget assumes a product catalog of about two pages (60 products in the reference catalog). The number of price reads can grow with the catalog, against the RN-15 limit of 20 requests per window shared with hourly synchronization.

## Consequences

### Positive

- Concurrent requests cannot both acquire a fresh lease.
- A recovered or repeated success avoids another ERP write. A bounded scan and a shared deadline limit the impact on sync.
- The portal can distinguish a known rejection from an uncertain outcome without claiming an order was never created.

### Negative

- The bounded scan can miss older orders. A retry then relies on the ERP recognizing the same idempotency key and payload.
- Confirm ordering when the test ERP has enough orders to populate two adjacent pages. Compare timestamp and order-number ordering within and across those pages. The observation describes the test data and does not establish a contract guarantee.

## Alternatives considered

### Retry creates inside the ERP client

The order workflow owns the lease, the common deadline, and the state transition. The ERP client remains single-attempt for creates.

### Scan until every ERP page is exhausted

An unbounded scan competes with sync for the shared quota and can exceed the send deadline. The bounded scan relies on RN-07 to protect the subsequent write.

## References

- [BACK-08 design](../../openspec/changes/submit-orders-to-erp/design.md)
- [BACK-08 change summary](../changes/submit-orders-to-erp.md)
- [ADR-0001: Shared ERP client](0001-erp-access-through-a-single-shared-client.md)
- [ADR-0005: Available credit](0005-available-credit-deducts-unbilled-orders.md)
