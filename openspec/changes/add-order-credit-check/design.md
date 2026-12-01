# Design: Order credit check

The decisions below follow task BACK-07, the PM decisions of 2026-11-30 (unbilled orders deduct the available credit, a deviation from RN-01) and 2026-12-01 (`POST /pedidos` reuses the order blocked by credit, already in BACK-06), the review of #29, PRD 3.1, US-006, RN-01, RN-02, RN-03, RN-12, RN-13, and RN-15, and the answers of the task owner on 2026-12-01. See `proposal.md` for the motivation and `specs/` for the observable behavior.

## Context

- BACK-05 put `calcularLimiteDisponivel` and `listOverdueReceivables` in `src/shared/credit/available-credit.ts` and the `CreditPosition` schema in `src/shared/credit/credit-position.schemas.ts`. The client list and the client profile (`customers.service.ts`) call `calcularLimiteDisponivel`.
- BACK-06 (`add-order-assembly`, active, not archived) returns `credito` and `disponivelAposPedidoCentavos` in every order response, from `orders.service.ts`. The query of unpaid ERP receivables (`findUnpaidReceivables` with `toDateOnly`) is copied in `customers.repository.ts` and `orders.repository.ts`.
- `src/shared/erp/erp-client.service.ts` is the only code that talks to the ERP (ADR-0001). It throws `ErpIndisponivelError` and `ErpLimiteDeUsoError` after its own retries, and `ErpRecusouError` with `erpStatus` for a 4xx answer. `listTitulos` accepts `cliente` and pages of at most 50.
- The ERP sends a receivable's `numero` and `pedidoErp` as integers and `parcela` as text ("1/3"); the database keeps `Titulo.numero`, `Titulo.pedidoErp`, and `Pedido.numeroErp` as text. `parseParcela` and `erpDay` live in `src/modules/sync/sync-titulos.service.ts`.
- The order statuses are `RASCUNHO`, `ENVIANDO`, `ENVIADO_AO_ERP`, `ERRO_DE_ENVIO`, `BLOQUEADO_POR_CREDITO`, `AGUARDANDO_FINANCEIRO`, `APROVADO`, and `RECUSADO`. `HistoricoStatus.em` defaults to the database `now()`, which is the same inside one transaction.
- Modules must not import other modules; `src/modules/orders/`, `src/modules/sync/`, and `src/shared/erp/` are in `CODEOWNERS`.

## Goals / Non-Goals

**Goals:**

- One rule and one set of queries for the available credit, so the client list, the client profile, and the order show the same number.
- A check that uses the ERP data of the moment and never lets an order through without it.
- A contract that FRONT-05 can use before the implementation is finished.

**Non-Goals:**

- The sending route and the sending itself (BACK-08).
- Saving the ERP data read by the check.
- New indexes or a migration.

## Decisions

### Contract first, two pull requests

- Following the Sprint 2 planning, the first pull request carries the OpenSpec change, `pedidosNaoFaturadosCentavos` in `credit-position.schemas.ts`, the regenerated `openapi.json`, and a test that the field is in the `CreditPosition` component. It also removes the minimum of 0 from `emAbertoCentavos` and `vencidoCentavos`, with a test, because an unpaid ERP credit note is a negative receivable and the strict response parse would answer 500 (the PM's decision for the dashboard sums in the review of #28).
- Unlike BACK-09, the routes that return `CreditPosition` already exist and parse their responses with a strict schema, so a required field that no code fills would make them answer 500. The contract pull request therefore also makes `calcularLimiteDisponivel` return `pedidosNaoFaturadosCentavos: 0`, with a unit test, and deducts nothing yet: the available credit does not change until the implementation pull request.
- After it is merged into `develop`, the same branch continues with the TDD cycle; the second pull request carries the implementation and its tests.

### The rule in `src/shared/credit/available-credit.ts`

- `calcularLimiteDisponivel` gains the input `pedidosNaoFaturadosCentavos` (required, so no caller forgets it), and `CreditPosition` gains the same field: `limiteDisponivelCentavos = limiteCreditoCentavos − emAbertoCentavos − vencidoCentavos − pedidosNaoFaturadosCentavos`. Overdue is still decided by `vencimento < hoje`, not by the ERP status, and spreadsheet receivables still never count.
- A pure function `somarPedidosNaoFaturados({ pedidos, pedidosFaturados, ignorarPedidoId })` adds the totals of the orders in `ENVIANDO`, and of the orders in `ENVIADO_AO_ERP` whose `numeroErp` is not in `pedidosFaturados`, skipping `ignorarPedidoId`. Both the database path and the check use it, so they cannot drift.
- An order counts as invoiced when its ERP number appears in any receivable of the client, paid or not: a paid receivable still means the order was invoiced, and counting the order again would lower the credit for nothing.

### The queries in `src/shared/credit/unpaid-receivables.ts`

- Functions that receive the `Database` and a list of client ids, called by the `customers` and `orders` repositories (the services keep depending on their repository interfaces):
  - `findUnpaidReceivables(database, clienteIds)`: unpaid ERP receivables as `CreditReceivable` with `clienteId` (the query and the `toDateOnly` moved from both repositories);
  - `findUnbilledOrderCandidates(database, clienteIds)`: the client's orders in `ENVIANDO` and `ENVIADO_AO_ERP`, with `id`, `clienteId`, `status`, `numeroErp`, and `totalCentavos`;
  - `findInvoicedOrderNumbers(database, clienteIds)`: the distinct `Titulo.pedidoErp` of the clients, whatever their status or origin.
- One query per kind for a whole list page, never one per client.

### `src/shared/erp/erp-receivables.ts`

- `parseParcela` and `erpDay` move here unchanged; `sync-titulos.service.ts` imports them (a `CODEOWNERS` path). A new `toCreditReceivable(titulo)` turns an ERP receivable into a `CreditReceivable` (`numero` and `pedidoErp` as text, `vencimento` as `YYYY-MM-DD` read before any offset, `origem` `ERP`).
- A receivable whose `parcela` cannot be parsed still uses credit: the check needs its amount, not its installment, so it keeps installment `0` instead of skipping it, unlike the sync, which cannot store it.

### The check: `conferirCredito` in `orders.service.ts`

- `OrdersService` receives an `ErpCreditReader` (`getCliente` and `listTitulos` of `ErpClient`, from `src/shared/erp`), injected by `create-app.ts` with the existing `erpClient`. No route calls the check in this change; BACK-08 calls it.
- Steps: load the order and its client from the database; `getCliente(codigoErp)`; when the status is not `ATIVO`, stop with `CLIENTE_NAO_ATIVO` and that status, without reading receivables (one call saved). Otherwise read `listTitulos({ cliente, tamanho: 50, pagina })` until `totalPaginas`, then the unbilled candidates from the database, and compute the credit with the ERP limit, the ERP receivables, and the ERP order numbers of the moment.
- `ErpRecusouError` with `erpStatus` 404 on `getCliente` means the client left the ERP: `CLIENTE_NAO_ATIVO` with status `NAO_ENCONTRADO_NO_ERP`. `ErpIndisponivelError`, `ErpLimiteDeUsoError`, and any other `ErpRecusouError` become `CreditoNaoConferidoError`, which BACK-08 turns into 503 `CREDITO_NAO_CONFERIDO`. The check never guesses: without a complete read, it does not answer.
- Result: `{ podeEnviar, motivo: null | "CLIENTE_NAO_ATIVO" | "CREDITO_INSUFICIENTE", statusClienteErp, credito, totalCentavos, excedenteCentavos }`. `credito` and `excedenteCentavos` are `null` for `CLIENTE_NAO_ATIVO`, since no credit was computed; `excedenteCentavos` is `0` when the order can be sent and `totalCentavos − limiteDisponivelCentavos` when it cannot.
- The total is the saved `Pedido.totalCentavos` (prices of the last item change); updating prices at sending is a question for BACK-08.
- Cost in the ERP: one `getCliente` and one `listTitulos` per page of 50, sharing the usage limit with the hourly sync (RN-15).

### Blocking an order above the limit

- Pending the PM's answer on the order's status when the check runs (see Open Questions). Fixed so far: the order goes to `BLOQUEADO_POR_CREDITO` with one `HistoricoStatus` entry by the user and the reason "Total acima do limite disponível" (RN-03), in one transaction that locks the order row with `SELECT ... FOR UPDATE`, as BACK-06 does, and records at most one status change, so the timeline order stays defined.

### `disponivelAposPedidoCentavos` by status

- `orders.service.ts` deducts the order's own total only in `RASCUNHO` and `BLOQUEADO_POR_CREDITO`; in any other status it returns `limiteDisponivelCentavos`, because the order is already in the unbilled orders or in the receivables.
- The rule is recorded as an added requirement of this change's `order-credit-check` capability, without editing the `add-order-assembly` artifacts, which belong to BACK-06; its author is told so in the handoff.

### Tests

- Unit: the rule and `somarPedidosNaoFaturados` in `available-credit.test.ts`; `parseParcela`, `erpDay`, and `toCreditReceivable` in `erp-receivables.test.ts`; `conferirCredito` in a new `orders-credit.test.ts` with an in-memory repository and a simulated `ErpCreditReader`, in a new `orders-credit-test-doubles.ts` (the BACK-06 test doubles stay as they are).
- Integration with PostgreSQL and a simulated ERP (an object with the `ErpClient` methods, as in the sync tests): the "done when" (an order above the limit becomes `BLOQUEADO_POR_CREDITO` with the excess, and the client profile shows the same available credit as `GET /pedidos/{id}`), two orders that pass the limit together, an invoiced order counted once, and the shared queries.
- The `customers` tests that assert the available credit gain the unbilled orders; their old expectations do not change when there are no orders.

## Risks / Trade-offs

- [An order in `ERRO_DE_ENVIO` may have reached the ERP and is not deducted] → The PM's formula leaves it out; recorded here and in the handoff to BACK-08, which resends it with the same key (RN-07).
- [Two checks of the same client at the same time] → Each one deducts the other only if both orders are already `ENVIANDO`; this depends on the open question below.
- [The check and the hourly sync share the ERP usage limit] → One call for the client and one per page of 50 receivables; a usage-limit answer fails the check instead of waiting long.
- [Lower available credit on screens after the change] → Expected: the unbilled orders are deducted everywhere at once, so the list, the profile, and the order agree.
- [An order invoiced after the last sync] → The profile still deducts it until the next sync brings its receivable; the check uses the ERP receivables of the moment, so it counts the order once.

## Migration Plan

- No database migration. Deploy the contract pull request, then the implementation. Rollback: revert the code; no data is changed except orders blocked by the check, which are valid statuses.

## Open Questions

- (PM) In which status is the order when the check runs, and from which status does the block record its history? Proposed: BACK-08 moves the order to `ENVIANDO` and then calls the check; the block records `ENVIANDO → BLOQUEADO_POR_CREDITO`; an order already `BLOQUEADO_POR_CREDITO` stays so without a new entry.
- (PM) `disponivelAposPedidoCentavos` belongs to the BACK-06 capability `order-assembly`, which is not archived; this change records the new rule in its own capability. Is that acceptable for the archive order of both changes?
