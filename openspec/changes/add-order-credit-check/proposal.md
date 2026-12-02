## Why

The first business goal of the portal is that no order goes above the client's credit limit (PRD 3.1, US-006). Today the portal only shows the available credit from the last hourly sync, and nothing stops an order before it is sent: a client blocked in the ERP after the draft was opened, or two orders that each fit the limit but pass it together, would reach the ERP. BACK-08 (sending orders) is blocked until the server can check credit.

## What Changes

- Available credit (RN-01) also deducts the orders the portal already sent and the ERP has not invoiced yet, as well as orders being sent, waiting for finance, or approved by finance. This is a deviation from RN-01 approved by the PM on 2026-11-30 (and extended on 2026-12-02 to reserve credit while finance decides): without it, two orders in a row that fit the limit one at a time pass it together. The formula becomes: credit limit − unpaid ERP receivables − portal orders in `ENVIADO_AO_ERP` whose ERP number appears in no saved ERP receivable − portal orders in `ENVIANDO`, `AGUARDANDO_FINANCEIRO`, or `APROVADO` (except the order being checked or an `AGUARDANDO_FINANCEIRO` order on its own screen).
- `CreditPosition` gains `pedidosNaoFaturadosCentavos`, and its open and overdue amounts lose their minimum of 0: an unpaid ERP credit note is a negative receivable, and the minimum would make the client profile and the order answer 500 (the PM's decision for the dashboard sums in the review of #28). The client list, the client profile, and the order show the same available credit, because all of them use the same rule and the same queries.
- The query of unpaid ERP receivables, today copied in the `customers` and `orders` repositories, moves to `src/shared/credit/`, next to the new query of unbilled orders.
- `disponivelAposPedidoCentavos` deducts the order's own total only while the order is `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, or `AGUARDANDO_FINANCEIRO` (on its own screen, `AGUARDANDO_FINANCEIRO` is skipped in the unbilled orders sum so its total is deducted once). In `ENVIANDO`, `ENVIADO_AO_ERP`, and `APROVADO`, its value is already in the unbilled orders or in the receivables, and deducting it again would count it twice; `ERRO_DE_ENVIO` and `RECUSADO` are deducted nowhere (`ERRO_DE_ENVIO` is a known risk).
- An order counts as invoiced when any saved ERP receivable, of any client, mentions its ERP number, compared as decimal text (spreadsheet receivables never release an order); an order in `ENVIADO_AO_ERP` without an ERP number counts as unbilled. A release rule for orders that the ERP never invoices is left to the PM (known risk).
- Add the credit check of the `orders` service (`conferirCredito`), with no route of its own; BACK-08 locks the order in `ENVIANDO`, reconciles it with the ERP, and then calls it. Any other status makes it fail. It reads the client's status, limit, and receivables from the ERP at that moment (US-006), without saving them, and the unbilled orders from the database:
  - a client that is not `ATIVO` in the ERP, or no longer exists there, cannot send (`CLIENTE_NAO_ATIVO`, RN-02); the check does not change the order;
  - an order with a valid finance approval (a status history entry to `APROVADO` with no later return to `RASCUNHO`, covering up to the approved total) is not blocked for credit when the client is `ATIVO`: it returns `podeEnviar: true` with the credit position and excess without changing the order (RN-03);
  - any other order whose total is above the available credit goes from `ENVIANDO` to `BLOQUEADO_POR_CREDITO`, written by the check itself with a status history entry and the reason "Total acima do limite disponível" (RN-03), only while the order is still `ENVIANDO`; the result carries the available credit, the total, and the excess, and BACK-08 only answers 422;
  - a total equal to the available credit can be sent ("menor ou igual", US-006);
  - an unavailable ERP, or its usage limit, makes the check throw its own error; without a check there is no sending.
- `parseParcela` and `erpDay` move from `src/modules/sync/sync-titulos.service.ts` to `src/shared/erp/erp-receivables.ts`, so the check converts ERP receivables without the `orders` module importing the `sync` module.
- Publish the new `CreditPosition` field in `openapi.json` first, in a pull request with the contract only, so FRONT-05 can start.

## Capabilities

### New Capabilities

- `order-credit-check`: the credit check before an order is sent, with the ERP data of that moment, and the block of an order above the available credit.

### Modified Capabilities

- `customer-profile`: the credit position also deducts the unbilled orders and shows their amount.
- `customer-search`: the available credit of each client in the list also deducts the unbilled orders.
- `order-assembly`: reading an order shows the unbilled orders in the credit position, and the credit after the order does not deduct the order's own total once it is sent. The capability comes from the active change `add-order-assembly` (BACK-06): this change does not edit its artifacts, and its delta replaces the requirement "Reading an order" when `add-order-assembly` is archived first (PM decision of 2026-12-01).

## Impact

- Business: an order above the limit, or for a client that stopped being `ATIVO`, cannot be sent (RN-02, RN-03); the client list, the profile, and the order agree on the available credit.
- API: `CreditPosition` gains a required field, in the client profile and in the order (`GET /pedidos/{id}` and the other order routes), and its open and overdue amounts may be negative. Both are additive for readers. The available credit in the list, the profile, and the order may become lower than before, by the unbilled orders. No new route.
- Database: no migration. The change reads `Titulo.pedidoErp`, `Pedido.numeroErp`, and `Pedido.status`, and writes `Pedido.status` and `HistoricoStatus` when it blocks an order.
- ERP: one `getCliente` call and one `listTitulos` call per page (50 receivables) per check, sharing the usage limit with the hourly sync (RN-15).
- Security: no new route and no new data in responses beyond an amount in cents. The ERP key stays in the ERP client (RN-14); no log line carries client data.
- Code ownership: `src/modules/sync/`, `src/modules/orders/`, and `src/shared/erp/` are in `CODEOWNERS`; the PM reviews the change.
- Documentation: change summary in `docs/changes/` with the RN-01 deviation, and an ADR for the deviation, since it changes a business rule used by several modules.

## In scope

- `src/shared/credit/`: the extended rule, the shared queries of unpaid receivables and unbilled orders, and the `CreditPosition` field.
- `src/shared/erp/erp-receivables.ts` and the `sync` module importing it.
- The `customers` module using the shared queries and the new rule in the list and the profile.
- The `orders` module: `conferirCredito`, the block with its history, and `disponivelAposPedidoCentavos` by status.
- Unit tests of the rule and the check; integration tests with PostgreSQL and a simulated ERP.

## Non-goals

- The sending route and the sending itself (`POST /pedidos/{id}/enviar`, BACK-08), including the 503 `CREDITO_NAO_CONFERIDO` answer.
- Sending a blocked order to finance (US-008, FRONT-16), including persisting the approved total when finance approves an order (checked against `totalCentavos` once US-008 stores it).
- Expiring a blocked order (open question in the PRD).
- Updating prices when the order is sent: BACK-08 saves the new prices on the items and answers `PRECOS_MUDARAM`; on the next sending, the check runs again with the new total.
- Deducting orders in `ERRO_DE_ENVIO`: the formula approved by the PM does not include them (recorded as a known risk). Such an order has no ERP number, so it would be counted twice if it became a receivable.
- Saving the ERP data read by the check: the hourly sync saves it.
