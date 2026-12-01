---
title: ADR-0005
status: proposed
date: 2026-12-01
owners: ["Luana Allatta Guerra"]
tags: [credit, orders, customers, erp, business-rule]
supersedes: null
superseded_by: null
---

# 0005: Available credit deducts unbilled orders, from one shared rule

## Context

RN-01 defines the available credit as the credit limit minus the client's unpaid ERP receivables. The ERP only creates a receivable when it invoices an order, which can take hours or days after the portal sends it. In that window, the order uses no credit under RN-01: two orders in a row that fit the limit one at a time pass it together, against the first business goal of the portal ("nenhum pedido acima do limite", PRD 3.1, US-006).

The available credit appears in three places that must agree: the client list (BACK-05), the client profile (BACK-05), and the order (BACK-06), and the credit check before sending (BACK-07) must compute it the same way. Before this change, the query of unpaid receivables was copied in the `customers` and `orders` repositories, and modules must not import each other.

## Decision

- The PM approved on 2026-11-30 a deviation from RN-01: available credit = credit limit − unpaid ERP receivables (open and overdue) − unbilled orders.
- Unbilled orders are the client's portal orders in `ENVIADO_AO_ERP` whose ERP number no receivable of the client mentions, whatever the receivable's status or origin, plus the client's orders in `ENVIANDO`. The credit check leaves out the order it is checking. Orders in any other status, including `ERRO_DE_ENVIO`, do not count.
- The rule lives once in `src/shared/credit/available-credit.ts` (`calcularLimiteDisponivel` with the required input `pedidosNaoFaturadosCentavos`, and `somarPedidosNaoFaturados`). The database queries live once in `src/shared/credit/unpaid-receivables.ts`, called by the `customers` and `orders` repositories. `CreditPosition` publishes `pedidosNaoFaturadosCentavos`.
- The screens use the receivables saved by the hourly sync. The credit check uses the ERP receivables of the moment, both to sum the receivables and to tell which orders were invoiced, and never saves them.
- Any future change to what uses credit must change these two shared files, not a module.

## Consequences

### Positive

- Two orders that pass the limit together cannot both be sent: the second check deducts the first.
- The client list, the client profile, the order, and the credit check show the same number, because they share one rule and one set of queries.
- An invoiced order counts once: as a receivable, never also as an unbilled order, even when its receivable is already paid.

### Negative

- The available credit on every screen becomes lower than before, by the unbilled orders; users must understand the new `pedidosNaoFaturadosCentavos` line.
- Until the next sync brings the receivable of an order invoiced in the meantime, the screens still deduct it as an unbilled order (the check does not, because it reads the ERP of the moment).
- An order in `ERRO_DE_ENVIO` may have reached the ERP and is not deducted; BACK-08 resends it with the same key (RN-07).
- Every credit position now runs two more small queries (orders and invoiced order numbers), one per kind for a whole page of clients.

## Alternatives considered

### Keep RN-01 as written

Rejected by the PM: it lets two orders in a row pass the limit together, the risk the portal exists to remove.

### Deduct only in the credit check, not on the screens

Rejected: the screens and the check would show different available credits for the same client, and the salesperson would build orders the check later refuses without seeing why.

### A copy of the rule in each module

Rejected: the `customers` and `orders` copies of the receivables query had already started to drift, and modules must not import each other; `src/shared/credit` is where BACK-05 put the rule.

## References

- Task BACK-07; PM decisions of 2026-11-30 (unbilled orders) and 2026-12-01 (`POST /pedidos` reuses the order blocked by credit).
- OpenSpec change `openspec/changes/add-order-credit-check/` and `docs/changes/add-order-credit-check.md`.
- PRD 3.1, US-006, RN-01, RN-03, RN-07, RN-13, RN-15; ADR-0001 (single ERP client).
