---
title: ADR-0007
status: proposed
date: 2026-12-03
owners: [Gabriel Freitas de Albuquerque]
tags: [orders, erp, idempotency, reconciliation]
supersedes: null
superseded_by: null
---

# 0007: Idempotent order submission and reconciliation

## Context

A portal request or ERP response can time out after the ERP creates an order. RN-07 requires the portal to avoid duplicate submissions across retries and concurrent requests. The ERP read quota is shared with sync.

## Decision

- Acquire the local send lease conditionally and record the previous status in the history. A lease can be resumed after three minutes. Each invocation has a two-minute deadline propagated to ERP reads and creates. Any final write checks the lease timestamp.
- Use the same stored submission key as the ERP idempotency key and send the portal order ID as referenciaPortal. The caller retries up to three eligible failures, waiting between attempts: the ERP Retry-After when it sends one, otherwise 500 ms before the second and 1000 ms before the third (`erpRetryDelayMs`, the same wait as the ERP reads; RN-15). A wait that would reach the two-minute deadline ends the send. The ERP client issues one create per call (S3T17, PR #73).
- Reconcile an uncertain or stale send before checking credit, refreshing prices, or sending again. Scan at most five pages of 50 orders and match referenciaPortal. The scan has three outcomes: found, absent (every page read without a match, including zero pages), and inconclusive (stopped at the page limit before the last page). Finding the order completes the local record without another create. Only an absent result rotates the submission key; an inconclusive one keeps the original key, so the ERP idempotency protects a later create. Repeating a successful request returns the saved full order and ERP number.
- Restore the previous status after technical failures before calling ERP create and return 503: CREDITO_NAO_CONFERIDO for reconciliation, the credit check, or a deadline exhausted before create; PRECOS_NAO_CONFERIDOS for a failed price read. After create, an uncertain outcome, including a deadline exhausted after the create call, is recorded as ERRO_DE_ENVIO and returns 502. A definitive ERP 422 returns the order to RASCUNHO with a new key. Credit blocking remains owned by BACK-07.
- Run the checks in a fixed order: (1) resolve the status; (2) refuse an order without items, before the lock, so it stays in its status; (3) acquire the lock; (4) reconcile; (5) check credit on the saved total (BACK-07); (6) read the current ERP prices and compare the recomputed total with totalConfirmadoCentavos; (7) create in the ERP. Reconciliation and the 200 of an already-sent order skip the price check.
- PM decisions, BACK-08 review on 2026-12-03:
  - JA_EM_ENVIO is only for a send in progress (statusPedido ENVIANDO). AGUARDANDO_FINANCEIRO, APROVADO, and RECUSADO answer 409 ENVIO_NAO_PERMITIDO with statusPedido. Recalled by the PM: the submission must not accept APROVADO before the approved total is recorded, so APROVADO stays out of the lock until US-008 adds the finance approval flow.
  - totalConfirmadoCentavos is required. A recomputed total different from it saves the new prices and answers 409 PRECOS_MUDARAM, with itens listing individual changes (empty when only the confirmed total is stale), totalAnteriorCentavos, and novoTotalCentavos.
  - A failed price read answers 503 PRECOS_NAO_CONFERIDOS. A product missing or inactive in the ERP answers 422 PRODUTO_INDISPONIVEL with produtos; the order goes back to its previous status, except an order from ERRO_DE_ENVIO, whose items are locked: it goes to RASCUNHO with a new submission key only when reconciliation read every page without finding it (absent). After an inconclusive scan the order may already be in the ERP under the original key, so it goes back to ERRO_DE_ENVIO with that key and locked items, still answering 422 PRODUTO_INDISPONIVEL. This is a separate trigger from the rotation after a reconciliation miss.
  - Luana's review of PR #40, blocker 1: when the reconciliation scan is inconclusive and the live credit check blocks the order, the API still answers 422 CREDITO_INSUFICIENTE, but the order goes back to ERRO_DE_ENVIO with the original key and locked items instead of BLOQUEADO_POR_CREDITO, and the history entry states that the previous send could not be confirmed in the ERP. An editable order could otherwise be resent with the original key and receive the old ERP order with different items.
  - Follow-up on PR #40 (2026-12-04): the same rule covers every outcome before the ERP create call after an inconclusive scan, not only the credit block. An inactive customer (422 CLIENTE_NAO_ATIVO), changed prices (409 PRECOS_MUDARAM, still saving the new prices), an unavailable product (422 PRODUTO_INDISPONIVEL), an ERP or deadline failure (503 CREDITO_NAO_CONFERIDO or PRECOS_NAO_CONFERIDOS), and an internal failure (500) all move the order to ERRO_DE_ENVIO with the original key and locked items, whatever status the sending entry in the history came from. Restoring that status was wrong for a stale ENVIANDO taken over from RASCUNHO or BLOQUEADO_POR_CREDITO: the order became editable while the ERP might already hold it under the original key. The HTTP answers do not change. Each history entry names the outcome and ends with "o envio anterior não pôde ser confirmado no ERP"; after changed prices, a new submission with the new total is accepted from ERRO_DE_ENVIO and keeps the original key.
  - Follow-up on PR #40 (2026-12-04), unfinished scan: a reconciliation scan that does not finish is also inconclusive. A submission that reconciles is treated as inconclusive from the start and stops being inconclusive only when the scan ends as found or absent. Before this, the flag changed only after the scan returned, so an ERP outage, deadline, invalid ERP answer, or internal error during the scan restored the previous status: a stale ENVIANDO taken over from RASCUNHO or BLOQUEADO_POR_CREDITO became editable with the original key. Now it goes to ERRO_DE_ENVIO with the original key and locked items, still answering 503 CREDITO_NAO_CONFERIDO for an ERP or deadline failure and 500 for an internal failure.
  - Bia's review of PR #40 (2026-12-05): an ERP 422 after an inconclusive scan, or after a retried create attempt in the same request, leaves the order in ERRO_DE_ENVIO with the original key and answers 422 ERP_RECUSOU. Under the unverified assumption below, the ERP may already hold the order and refuse the repeat, so a new key would duplicate it. Only a single create attempt with no inconclusive scan returns the order to RASCUNHO with a new key. The deadline is also checked after the lock is confirmed for each create attempt, so a deadline that passes meanwhile answers 503 without counting an attempt.
  - Luana's review of PR #40, should-fix items: the ERP order is checked against the portal items both ways. A different quantity or an extra ERP item is not a success: the order goes to ERRO_DE_ENVIO with the original key, no ERP number, a history entry naming the case, and 502 ERRO_DE_ENVIO, after the create call and after reconciliation alike. Before the create call, only ERP read, credit, and deadline failures answer 503 CREDITO_NAO_CONFERIDO or PRECOS_NAO_CONFERIDOS; any other failure restores the previous status and answers 500. The ERRO_DE_ENVIO history entry states the number of create attempts actually made.
  - An order without items answers 422 PEDIDO_SEM_ITENS (Luana's review of PR #37; confirmed by the PM on 2026-12-05: an order without items is never sent, although a draft may be empty while it is assembled).
- A stale ENVIANDO (lease older than three minutes) is still taken over by the lock and reconciled; JA_EM_ENVIO answers a send in progress.
- When the conditional lock write fails, the order is read once and the status is resolved again: a double click on an order already sent returns 200 with its ERP number. An order still in a lock status gets one more lock attempt; a second failure, and a lock that changed right after it was taken, answer by the status saved in the database: ENVIADO_AO_ERP returns 200 with the order, AGUARDANDO_FINANCEIRO, APROVADO, and RECUSADO answer 409 ENVIO_NAO_PERMITIDO, ENVIANDO answers 409 JA_EM_ENVIO, and a start status (RASCUNHO, BLOQUEADO_POR_CREDITO, ERRO_DE_ENVIO), which no 409 of the contract accepts, answers 500 with the saved status in the logged cause. No loop: every path ends (S3T17, PR #73). The service decides whether the lock may be taken (start status or stale ENVIANDO); the repository only runs the conditional update on id, status, and atualizadoEm.
- The ERP documentation does not guarantee the ordering of GET /v1/pedidos. The implementation scans returned pages in ascending page number and assumes no sort key or sort direction. On 2026-12-03, two authenticated reads of pages 1 and 2 with tamanho=10 succeeded in the test ERP. Both returned zero orders. The sample cannot establish ordering within a page or across the page boundary. On 2026-12-03 at 20:13, an order created moments before was found within the first two pages of 50. This is one indication consistent with newest-first ordering, not a verification; the question remains open.
- The per-submission request budget assumes a product catalog of about two pages (60 products in the reference catalog). The number of price reads can grow with the catalog, against the RN-15 limit of 20 requests per window shared with hourly synchronization.

### Responses of POST /pedidos/{id}/enviar

| HTTP | codigo                | When                                                                                 |
| ---- | --------------------- | ------------------------------------------------------------------------------------ |
| 200  | —                     | Sent now, found by reconciliation, or already ENVIADO_AO_ERP (OrderSubmitted)        |
| 400  | —                     | Malformed id or body, or no totalConfirmadoCentavos                                  |
| 401  | —                     | No valid session                                                                     |
| 403  | —                     | Role or salesperson cannot submit                                                    |
| 404  | —                     | Not found or outside the portfolio (RN-08)                                           |
| 409  | JA_EM_ENVIO           | A send in progress (statusPedido ENVIANDO)                                           |
| 409  | ENVIO_NAO_PERMITIDO   | AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO                                         |
| 409  | PRECOS_MUDARAM        | Recomputed total differs from totalConfirmadoCentavos; new prices saved              |
| 422  | PEDIDO_SEM_ITENS      | No items; checked before the lock                                                    |
| 422  | CLIENTE_NAO_ATIVO     | Customer blocked, inactive, or missing in the ERP                                    |
| 422  | CREDITO_INSUFICIENTE  | BACK-07 blocks by credit                                                             |
| 422  | PRODUTO_INDISPONIVEL  | Product missing or inactive in the ERP                                               |
| 422  | ERP_RECUSOU           | ERP refusal; RASCUNHO with a new key, or ERRO_DE_ENVIO with the original key         |
| 502  | ERRO_DE_ENVIO         | Uncertain outcome after the create call                                              |
| 503  | CREDITO_NAO_CONFERIDO | ERP unavailable or deadline exhausted before create (reconciliation or credit check) |
| 503  | PRECOS_NAO_CONFERIDOS | ERP failed while reading prices                                                      |

Acceptance is reserved for the PM.

## Consequences

### Positive

- Concurrent requests cannot both acquire a fresh lease.
- A recovered or repeated success avoids another ERP write. A bounded scan and a shared deadline limit the impact on sync.
- The portal can distinguish a known rejection from an uncertain outcome without claiming an order was never created.

### Negative

- The bounded scan can miss older orders. A retry then relies on the ERP recognizing the same idempotency key and payload.
- With divergent ERP items, every new attempt finds the same ERP order again and fails with the same reason. The key is not rotated, because a new key would duplicate the order in the ERP. Resolving it requires manual action in the ERP; this is a known limitation.
- After an inconclusive scan, every outcome before the create call leaves the order in ERRO_DE_ENVIO with locked items, even when the send started from RASCUNHO or BLOQUEADO_POR_CREDITO. The user cannot reduce the order to fit the credit or remove an unavailable product; it can only be resent with the same items (at the confirmed new total, after changed prices) once the cause is gone.
- An order with an unavailable product cannot be sent until the user removes it; repeating does not help, so the answer names each product.
- Verified on 2026-12-05 against the test ERP (PM review of PR #40, at Luana's request): the protection after an inconclusive scan depends on the ERP returning the original order when it receives the same Idempotency-Key with the same content. Two direct `POST /v1/pedidos` calls with the same key and payload (customer C0003, one unit of P00001) both answered order 70033, `GET /v1/pedidos` then held exactly one order with that referenciaPortal, and a third call with the same key and a different quantity answered 409. The ERP Swagger documents only that 409.
- Still unverified: whether the ERP validates the 422 before checking the key, in which case a resend could be refused instead of returning the existing order. This is why an ERP 422 after an inconclusive scan or a retried attempt keeps the original key.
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
