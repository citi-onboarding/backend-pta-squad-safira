# Design: Order credit check

The decisions below follow task BACK-07, the PM decisions of 2026-11-30 (unbilled orders deduct the available credit, a deviation from RN-01), 2026-12-01 (`POST /pedidos` reuses the order blocked by credit, already in BACK-06), and 2026-12-02 (finance approval and reserving credit for `AGUARDANDO_FINANCEIRO` and `APROVADO`), the review of #29, PRD 3.1, US-006, RN-01, RN-02, RN-03, RN-12, RN-13, and RN-15, and the answers of the task owner on 2026-12-01. See `proposal.md` for the motivation and `specs/` for the observable behavior.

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

- Following the Sprint 2 planning, the first pull request carries the OpenSpec change, `pedidosNaoFaturadosCentavos` in `credit-position.schemas.ts`, the "Not deducted yet in this version" contract notice on both `CreditPosition` and `CustomerListItem.limiteDisponivelCentavos` (`customers.schemas.ts`), the regenerated `openapi.json`, and tests that the field and notices are published in the OpenAPI schemas. It also removes the minimum of 0 from `emAbertoCentavos` and `vencidoCentavos`, with a test, because an unpaid ERP credit note is a negative receivable and the strict response parse would answer 500 (the PM's decision for the dashboard sums in the review of #28).
- Unlike BACK-09, the routes that return `CreditPosition` already exist and parse their responses with a strict schema, so a required field that no code fills would make them answer 500. The contract pull request therefore also makes `calcularLimiteDisponivel` return `pedidosNaoFaturadosCentavos: 0`, with a unit test, and deducts nothing yet: the available credit does not change until the implementation pull request.
- After it is merged into `develop`, the same branch continues with the TDD cycle; the second pull request carries the implementation and its tests.

### The rule in `src/shared/credit/available-credit.ts`

- `calcularLimiteDisponivel` gains the input `pedidosNaoFaturadosCentavos` (required, so no caller forgets it), and `CreditPosition` gains the same field: `limiteDisponivelCentavos = limiteCreditoCentavos − emAbertoCentavos − vencidoCentavos − pedidosNaoFaturadosCentavos`. Overdue is still decided by `vencimento < hoje`, not by the ERP status, and spreadsheet receivables still never count.
- A pure function `somarPedidosNaoFaturados({ pedidos, pedidosFaturados, ignorarPedidoId })` adds the totals of the orders in `ENVIANDO`, `AGUARDANDO_FINANCEIRO`, and `APROVADO`, and of the orders in `ENVIADO_AO_ERP` whose `numeroErp` is not in `pedidosFaturados`, skipping `ignorarPedidoId` (used for the order being checked in `conferirCredito` and for an `AGUARDANDO_FINANCEIRO` order on its own screen). Counting `AGUARDANDO_FINANCEIRO` and `APROVADO` reserves credit while finance decides and releases it if finance refuses (`RECUSADO`; PM review of #33 on 2026-12-02). Both the database path and the check use it, so they cannot drift.
- An order counts as invoiced when its ERP number appears in any saved ERP receivable (origin `ERP`), of any client, paid or not (the task's formula: "não aparece em nenhum `Titulo.pedidoErp`"). A paid receivable still means the order was invoiced, and the ERP order number identifies the order in the whole ERP, so a receivable under another client code also releases it (PM review of #33). The check also looks at the client's ERP receivables of the moment.
- Spreadsheet receivables (origin `PLANILHA`) never release an order: their `pedidoErp` comes from the old process (`num_pedido` in the spreadsheet, such as 40486), is not guaranteed to follow the ERP numbering or the decimal-text format, and a repeated number would release a new portal order as soon as it is sent. Every portal order is invoiced by the ERP, so an ERP receivable is enough.
- ERP order numbers are compared as text: the decimal text of the ERP integer, without leading zeros or spaces. The receivables sync already saves `Titulo.pedidoErp` as `String(pedidoErp)`; BACK-08 must save `Pedido.numeroErp` the same way (`String(numero)` of the ERP answer).
- An order in `ENVIADO_AO_ERP` without an ERP number counts as unbilled: nothing can release it, and not counting it could let an order pass the limit.

### The queries in `src/shared/credit/unpaid-receivables.ts`

- Functions that receive the `Database` and a list of client ids, called by the `customers` and `orders` repositories (the services keep depending on their repository interfaces):
  - `findUnpaidReceivables(database, clienteIds)`: unpaid ERP receivables as `CreditReceivable` with `clienteId` (the query and the `toDateOnly` moved from both repositories);
  - `findUnbilledOrderCandidates(database, clienteIds)`: the client's orders in `ENVIANDO`, `ENVIADO_AO_ERP`, `AGUARDANDO_FINANCEIRO`, and `APROVADO`, with `id`, `clienteId`, `status`, `numeroErp`, and `totalCentavos`;
  - `findInvoicedOrderNumbers(database, numerosErp)`: which of the given ERP order numbers appear in any saved ERP receivable (distinct `Titulo.pedidoErp` with origin `ERP`, whatever the client or status), asked only for the numbers of the candidate orders.
- One query per kind for a whole list page, never one per client.

### `src/shared/erp/erp-receivables.ts`

- `parseParcela` and `erpDay` move here unchanged; `sync-titulos.service.ts` imports them (a `CODEOWNERS` path). A new `toCreditReceivable(titulo)` turns an ERP receivable into a `CreditReceivable` (`numero` and `pedidoErp` as text, `vencimento` as `YYYY-MM-DD` read before any offset, `origem` `ERP`).
- A receivable whose `parcela` cannot be parsed still uses credit: the check needs its amount, not its installment, so it keeps installment `0` instead of skipping it, unlike the sync, which cannot store it.

### The check: `conferirCredito` in `orders.service.ts`

- After verifying the ERP client status, finish reading the local order candidates and their saved invoice numbers before reading the first ERP receivables page. Keep this local result for the calculation even if the sync writes while the ERP is being read. The global invoice-number rule still releases a reservation linked to an ERP receivable under another client code, even if that receivable is absent from the checked client's ERP response.

- `OrdersService` receives an `ErpCreditReader` (`getCliente` and `listTitulos` of `ErpClient`, from `src/shared/erp`), injected by `create-app.ts` with the existing `erpClient`. No route calls the check in this change; BACK-08 calls it.
- Steps: load the order and its client from the database; an order that is not `ENVIANDO` fails with `PedidoNaoEstaEnviandoError` before any ERP call (BACK-08 locks and reconciles the order in `ENVIANDO` before calling the check, PM decision of 2026-12-01); `getCliente(codigoErp)`; when the status is not `ATIVO`, stop with `CLIENTE_NAO_ATIVO` and that status, without reading receivables (one call saved; RN-02 has no exception for finance approval). Otherwise read the unbilled candidates from the database, then `findInvoicedOrderNumbers` for any `ENVIADO_AO_ERP` candidate numbers, then `listTitulos({ cliente, tamanho: 50, pagina })` until `totalPaginas` (so an order invoiced under another client code also counts once), and compute the credit with the ERP limit, the ERP receivables, and the combined invoiced ERP order numbers of the moment.
- Finance approval: `conferirCredito` checks `order.historico` (chronologically) for an entry with `para === "APROVADO"` that has no later entry with `para === "RASCUNHO"` (so retrying after `ERRO_DE_ENVIO` keeps the approval, while editing back to `RASCUNHO` revokes it; PM decision of 2026-12-02). When such an approval exists and the client is `ATIVO`, even if `excedenteCentavos > 0`, the check does not block the order: it returns `podeEnviar: true`, `motivo: null`, `credito`, `totalCentavos`, and `excedenteCentavos` without calling `blockForCredit`. Note for US-008 / FRONT-16: `Pedido` and `HistoricoStatus` do not store an approved total yet, so persisting `totalAprovadoCentavos` on approval and blocking when `PRECOS_MUDARAM` pushes `totalCentavos` above it belongs to the finance-approval backend; BACK-08 must also allow `APROVADO` in its sending lock once US-008 ships.
- `ErpRecusouError` with `erpStatus` 404 on `getCliente` means the client left the ERP: `CLIENTE_NAO_ATIVO` with status `NAO_ENCONTRADO_NO_ERP`. `ErpIndisponivelError`, `ErpLimiteDeUsoError`, and any other `ErpRecusouError` become `CreditoNaoConferidoError`, which BACK-08 turns into 503 `CREDITO_NAO_CONFERIDO`. The check never guesses: without a complete read, it does not answer.
- Result: `{ podeEnviar, motivo: null | "CLIENTE_NAO_ATIVO" | "CREDITO_INSUFICIENTE", statusClienteErp, credito, totalCentavos, excedenteCentavos }`. `credito` and `excedenteCentavos` are `null` for `CLIENTE_NAO_ATIVO`, since no credit was computed; when credit is computed, `excedenteCentavos` is `max(0, totalCentavos − limiteDisponivelCentavos)`, including when a valid finance approval allows sending above the available credit.
- The total is the saved `Pedido.totalCentavos`. When prices change, BACK-08 saves the new prices on the items and answers `PRECOS_MUDARAM`; the next sending runs the check again with the new total.
- Cost in the ERP: one `getCliente` and one `listTitulos` per page of 50, sharing the usage limit with the hourly sync (RN-15).

### Blocking an order above the limit

- On `CREDITO_INSUFICIENTE`, the check itself writes the block; BACK-08 only answers 422 (PM decision of 2026-12-01, which also corrected BACK-08).
- One transaction in the repository (`blockForCredit`): a conditional `pedido.updateMany({ where: { id, status: "ENVIANDO", atualizadoEm: expectedUpdatedAt }, data: { status: "BLOQUEADO_POR_CREDITO" } })`, and only when it changed one row, a `HistoricoStatus` entry from `ENVIANDO` to `BLOQUEADO_POR_CREDITO` by the sending user with the reason "Total acima do limite disponível" (RN-03). It is the only status change of the transaction, so the timeline order, which uses the database `now()`, stays defined.
- The block compares the order timestamp captured when the check starts. BACK-08 must advance atualizadoEm at every new sending attempt, including retries that remain in ENVIANDO. If the condition matches no row, the check raises PedidoNaoEstaEnviandoError without writing history.

### `disponivelAposPedidoCentavos` by status

- `orders.service.ts` deducts the order's own total in `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, and `AGUARDANDO_FINANCEIRO`. Because `AGUARDANDO_FINANCEIRO` now counts in `somarPedidosNaoFaturados`, reading an `AGUARDANDO_FINANCEIRO` order on its own screen passes `ignorarPedidoId: record.id` to `somarPedidosNaoFaturados` so its total is deducted once in `disponivelAposPedidoCentavos` (PM review of #33 on 2026-12-02). In `ENVIANDO`, `ENVIADO_AO_ERP`, and `APROVADO` it returns `limiteDisponivelCentavos`, because the order is already deducted in `pedidosNaoFaturadosCentavos` or as receivables. In `ERRO_DE_ENVIO` and `RECUSADO` it also returns `limiteDisponivelCentavos`, although the order is deducted nowhere (see Risks).
- The rule is recorded as `MODIFIED Requirement: Reading an order` in this change's `specs/order-assembly/spec.md`, with the whole corrected text, without editing the `add-order-assembly` artifacts, which belong to BACK-06. `add-order-assembly` is archived first, and archiving this change then replaces the old requirement (PM decision of 2026-12-01). The author of BACK-06 is told so in the handoff.

### Tests

- Unit: the rule and `somarPedidosNaoFaturados` in `available-credit.test.ts`; `parseParcela`, `erpDay`, and `toCreditReceivable` in `erp-receivables.test.ts`; `conferirCredito` in a new `orders-credit.test.ts` with an in-memory repository and a simulated `ErpCreditReader`, in a new `orders-credit-test-doubles.ts` (the BACK-06 test doubles stay as they are).
- Integration with PostgreSQL and a simulated ERP (an object with the `ErpClient` methods, as in the sync tests): the "done when" (an order above the limit becomes `BLOQUEADO_POR_CREDITO` with the excess, and the client profile shows the same available credit as `GET /pedidos/{id}`), two orders that pass the limit together, an invoiced order counted once, and the shared queries.
- The `customers` tests that assert the available credit gain the unbilled orders; their old expectations do not change when there are no orders.

## Risks / Trade-offs

- [An order in `ERRO_DE_ENVIO` may have reached the ERP and is not deducted] → The PM's formula leaves it out; counting it would also be wrong, because it has no ERP number and would be counted twice once it became a receivable. Recorded here and in the handoff to BACK-08, which resends it with the same key (RN-07).
- [Orders deducted nowhere: `ERRO_DE_ENVIO`] → The credit after the order equals the available credit, and a later resend uses credit that the screen did not show. `ERRO_DE_ENVIO` is the PM's decision. Owner: PM.
- [An order in `ENVIADO_AO_ERP` that never becomes a receivable] → It stays deducted until a saved ERP receivable mentions its ERP number: when the ERP cancels the order, when the order was saved without an ERP number, or when the receivables sync (`sync-titulos.service.ts`) skips a receivable because its `parcela` cannot be parsed or its client is not yet in the portal, the client's available credit stays lower in the list, the profile, and every check, and may refuse valid orders. Handled now: any client's saved ERP receivable releases it, the numbers are compared in one format, and an order without a number counts (spec scenario). Not handled: a release rule for cancelled, never-invoiced, or sync-skipped orders (for example, BACK-08 reconciling sent orders with `consultarPedido`, or a deadline). Owner: PM, who decides the rule and the task that implements it; until then, finance can see the order in the client profile's unbilled amount.
- [Two checks of the same client at the same time] → Both orders are already `ENVIANDO` when they are checked, so each check deducts the other; together they can never pass the limit (at worst both are blocked).
- [A sending resumed while the check reads the ERP] → The block compares the original atualizadoEm and ENVIANDO status. BACK-08 advances atualizadoEm for every attempt and verifies ownership before submitting to the ERP, including when the credit check returns podeEnviar true.
- [The check and the hourly sync share the ERP usage limit] → One call for the client and one per page of 50 receivables; a usage-limit answer fails the check instead of waiting long.
- [Lower available credit on screens after the change] → Expected: the unbilled orders are deducted everywhere at once, so the list, the profile, and the order agree.
- [An order invoiced after the last sync] → The profile still deducts it until the next sync brings its receivable; the check uses the ERP receivables of the moment, so it counts the order once.

## Migration Plan

- No database migration. Deploy the contract pull request, then the implementation. Rollback: revert the code; no data is changed except orders blocked by the check, which are valid statuses.

## Open Questions

None.

Answered by the PM on 2026-12-01 and 2026-12-02:

- 2026-12-01: the check runs on an order in `ENVIANDO` and fails in any other status; it writes `ENVIANDO → BLOQUEADO_POR_CREDITO` itself, conditionally; the case "already `BLOQUEADO_POR_CREDITO`" does not happen; `disponivelAposPedidoCentavos` is a `MODIFIED` delta of `order-assembly`, archived after `add-order-assembly`; orders in `ERRO_DE_ENVIO` are not deducted; the check uses the saved total.
- 2026-12-02: a valid finance approval (`para === "APROVADO"` in `HistoricoStatus` with no later `para === "RASCUNHO"`) still enforces `CLIENTE_NAO_ATIVO` (RN-02) but does not block for credit, returning `podeEnviar: true`, `credito`, and `excedenteCentavos` (covering up to the approved total once US-008 persists it); `AGUARDANDO_FINANCEIRO` and `APROVADO` count as unbilled orders (with `AGUARDANDO_FINANCEIRO` ignored on its own order screen and `APROVADO` returning `limiteDisponivelCentavos` for `disponivelAposPedidoCentavos`); sync-skipped receivables are part of the never-invoiced risk.
