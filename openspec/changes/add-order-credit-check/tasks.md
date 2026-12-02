# Tasks

## 1. SDD

- [x] 1.1 Write the proposal, the specs (`customer-profile`, `customer-search`, `order-credit-check`, `order-assembly`), and the design, with the task owner's answers of 2026-12-01 (contract first on the same branch, orders in `ERRO_DE_ENVIO` not deducted, saved total).
- [x] 1.2 Record the PM's answers of 2026-12-01: the check runs only on an order in `ENVIANDO` and writes `ENVIANDO → BLOQUEADO_POR_CREDITO` itself, conditionally; `disponivelAposPedidoCentavos` as a `MODIFIED` delta of `order-assembly`.
- [x] 1.3 Run `openspec validate add-order-credit-check --strict`.

## 2. Contract (first pull request)

- [x] 2.1 Red: developer writes a test that `CreditPosition` in the OpenAPI document has `pedidosNaoFaturadosCentavos`, a unit test that `calcularLimiteDisponivel` returns it, and a test that negative open and overdue amounts (credit notes) are accepted, and runs them to see them fail.
- [x] 2.2 Green: add `pedidosNaoFaturadosCentavos` to `credit-position.schemas.ts` and to `CreditPosition`, returned as `0` with no deduction yet; remove the minimum of `emAbertoCentavos` and `vencidoCentavos`; add the field to the tests that compare the whole credit position; regenerate `openapi.json`.
- [x] 2.3 Run `pnpm format:check`, `pnpm verify`, `pnpm test:integration`, and `pnpm build`, and write the contract pull request description.
- [x] 2.4 Open the contract pull request to `develop` so FRONT-05 can use it (the task owner opens it).

## 3. Red

- [x] 3.1 Developer writes unit tests for the rule: unbilled orders deducted, invoiced order counted once (paid or not), orders in `ENVIANDO` deducted, the checked order skipped, and `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, and `ERRO_DE_ENVIO` not deducted.
- [x] 3.2 Developer writes unit tests for `parseParcela`, `erpDay`, and `toCreditReceivable` in `src/shared/erp/erp-receivables.test.ts`.
- [x] 3.3 Developer writes unit tests for `conferirCredito` with a simulated ERP, with the checked order in `ENVIANDO`: any other status fails without calling the ERP; total equal to the available credit passes and one cent above blocks (`ENVIANDO → BLOQUEADO_POR_CREDITO` with history and reason); an order that left `ENVIANDO` during the check is not overwritten; client blocked, inactive, or removed from the ERP; two orders that pass the limit together; receivables on several pages; ERP down and usage limit throw the check's own error without changing the order; an order invoiced after the last sync counted once.
- [x] 3.4 Developer writes unit tests for `disponivelAposPedidoCentavos` by status, and updates the `customers` unit tests that assert the available credit.
- [x] 3.5 Developer writes PostgreSQL integration tests with a simulated ERP: the "done when" (an order above the limit becomes `BLOQUEADO_POR_CREDITO` with the excess and its history, and the client profile shows the same available credit as `GET /pedidos/{id}`), the shared queries, and the client list with an unbilled order.
- [x] 3.6 Run the tests and confirm that they fail for the expected reason.

## 4. Green

- [x] 4.1 Move `parseParcela` and `erpDay` to `src/shared/erp/erp-receivables.ts`, add `toCreditReceivable`, and make `sync-titulos.service.ts` import them.
- [x] 4.2 Extend `calcularLimiteDisponivel` with the unbilled orders and add `somarPedidosNaoFaturados` in `available-credit.ts`.
- [x] 4.3 Create `src/shared/credit/unpaid-receivables.ts` with `findUnpaidReceivables`, `findUnbilledOrderCandidates`, and `findInvoicedOrderNumbers`, and use them in `customers.repository.ts` and `orders.repository.ts`, removing the copies.
- [x] 4.4 Pass the unbilled orders to both calls of `calcularLimiteDisponivel` in `customers.service.ts` and to the order credit in `orders.service.ts`.
- [x] 4.5 Implement `conferirCredito`, `CreditoNaoConferidoError`, and the block with its history in `orders.service.ts` and `orders.repository.ts`, and inject the ERP client in `src/app/create-app.ts`.
- [x] 4.6 Return `disponivelAposPedidoCentavos` by status in `orders.service.ts`.
- [x] 4.7 Run the tests until they pass.

## 5. Refactor

- [x] 5.1 Review names, duplication, and logs (no client data in logs).
- [x] 5.2 Run the tests again after refactoring.

## 6. Consolidation

- [x] 6.1 Write the ADR of the RN-01 deviation in `docs/adr/` with `docs/templates/adr.md`, and `docs/changes/add-order-credit-check.md` with `docs/templates/change.md`.
- [x] 6.2 Run `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm test:integration`, and `pnpm build`.
- [x] 6.3 Run `openspec validate add-order-credit-check --strict`.
- [x] 6.4 With real clients synchronized from the ERP (the seed clients are not in the ERP), check that the client profile and an order show the same available credit.
- [ ] 6.5 Write the handoff for BACK-08, FRONT-05, IA-03, and FRONT-16 (and a note to the author of BACK-06 about the `disponivelAposPedidoCentavos` rule), and open the implementation pull request to `develop`.

## 9. PM review of the contract (#33)

- [x] 9.1 Update the specs and the design: `AGUARDANDO_FINANCEIRO` deducts the order's own total; the text of the other statuses no longer says they are deducted; any saved receivable, of any client, releases an order; ERP numbers compared as decimal text; an order in `ENVIADO_AO_ERP` without an ERP number counts; the never-invoiced order as a risk with its owner.
- [x] 9.2 Run `pnpm test:coverage` on the contract and record it in the pull request.
- [x] 9.4 Limit the release to ERP receivables (a spreadsheet receivable with the same order number does not release an order), and record the order approved by finance as an open question for the PM.
- [x] 9.6 Say in the `CreditPosition` descriptions that the unbilled orders are not deducted yet in the contract version (pair review of #33); the implementation restores the final text.
- [x] 9.5 Record the PM's answers of 2026-12-02 in the specs and design: finance approval rule (valid `APROVADO` entry with no later `RASCUNHO`, approved-total rule for US-008, no Open Questions), `AGUARDANDO_FINANCEIRO` and `APROVADO` counted as unbilled orders (and `AGUARDANDO_FINANCEIRO` ignored on its own order screen; `APROVADO` using `limiteDisponivelCentavos` for `disponivelAposPedidoCentavos`), and sync-skipped receivables in the never-invoiced risk.
- [x] 9.7 Update `CustomerListItem.limiteDisponivelCentavos` description in `src/modules/customers/customers.schemas.ts` with the unbilled orders formula and the "Not deducted yet in this version" notice, add a schema test, and regenerate `openapi.json`.
- [x] 9.3 Red and Green in the implementation: `AGUARDANDO_FINANCEIRO` deducts its own total once (`ignorarPedidoId` on its own order screen) and `APROVADO` counts in unbilled orders (`somarPedidosNaoFaturados` / `findUnbilledOrderCandidates`) with `disponivelAposPedidoCentavos` equal to `limiteDisponivelCentavos`; `findInvoicedOrderNumbers` checks any client's saved ERP receivables (`origem: "ERP"`); `ENVIADO_AO_ERP` without `numeroErp` counts; `conferirCredito` respects valid finance approval and checks saved ERP receivables too; remove the "Not deducted yet" notice from `credit-position.schemas.ts` and `customers.schemas.ts`; add the FRONT-05 `usedPercent` clamp note and BACK-08 `APROVADO` lock note to the handoff.

## 10. Concurrency review follow-up

- [x] 10.1 Add failing regressions for a sync write during the live ERP read and a newer sending attempt with a changed order timestamp.
- [x] 10.2 Read saved invoice numbers before requesting ERP receivables, then compare the initial order timestamp in the conditional block.
- [x] 10.3 Verify the regressions and document the timestamp requirement for BACK-08.
