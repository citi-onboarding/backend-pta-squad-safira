---
change_id: add-order-credit-check
date: 2026-12-02
status: in-progress
owners: [Luana Allatta Guerra]
tags: [credit, orders, customers, erp]
related_adrs: [ADR-0005]
openspec_change: openspec/changes/add-order-credit-check/
---

# Check credit before an order is sent

## Objective

No order may go above the client's credit limit (PRD 3.1, US-006). This change makes the available credit deduct the orders already sent and not invoiced, everywhere it is shown, and adds the credit check that BACK-08 runs, with the ERP data of the moment, before sending an order (task BACK-07).

## Change made

- `src/shared/credit/credit-position.schemas.ts`: `CreditPosition` gains `pedidosNaoFaturadosCentavos`; `emAbertoCentavos` and `vencidoCentavos` lose their minimum of 0, because an unpaid ERP credit note is a negative receivable (the PM's decision for the dashboard sums in the review of #28). Published first, in the contract pull request.
- `src/shared/credit/available-credit.ts`: `calcularLimiteDisponivel` takes the required input `pedidosNaoFaturadosCentavos` and deducts it; `somarPedidosNaoFaturados` adds the orders in `ENVIANDO`, `AGUARDANDO_FINANCEIRO`, and `APROVADO` and the orders in `ENVIADO_AO_ERP` whose ERP number no ERP receivable mentions. The check skips the current order. This is the RN-01 deviation approved by the PM on 2026-11-30 (ADR-0005).
- `src/shared/credit/unpaid-receivables.ts`: the database queries of unpaid ERP receivables (moved from the `customers` and `orders` repositories, which had copies), unbilled order candidates, and invoiced ERP order numbers, one query per kind for a list of clients.
- `src/shared/erp/erp-receivables.ts`: `parseParcela` and `erpDay` moved from `src/modules/sync/sync-titulos.service.ts`, which now imports them, and `toCreditReceivable`, which turns an ERP receivable into a credit receivable.
- `src/modules/customers`: the client list and the client profile deduct the unbilled orders through the shared queries.
- `src/modules/orders/orders.service.ts`:
  - `conferirCredito(pedidoId, usuarioId)` accepts only an order in `ENVIANDO` (`PedidoNaoEstaEnviandoError` otherwise, before any ERP call), reads the client and every page of its receivables (50 per page) from the ERP through an injected `ErpCreditReader`, and the unbilled orders from the database. It reads candidate orders and saved invoice numbers before the first live ERP receivables page, so a sync during the ERP read cannot release a reservation based on a title missing from that response; it returns `{ podeEnviar, motivo, statusClienteErp, credito, totalCentavos, excedenteCentavos }` and throws `CreditoNaoConferidoError` when the ERP cannot be read;
  - on `CREDITO_INSUFICIENTE`, `orders.repository.ts` (`blockForCredit`) writes `ENVIANDO → BLOQUEADO_POR_CREDITO` in one transaction: a conditional `updateMany` on `status: "ENVIANDO"` and the original `atualizadoEm` and, only when it changed the order, one `HistoricoStatus` entry by the user with the reason "Total acima do limite disponível";
  - the order's credit deducts the unbilled orders, and `disponivelAposPedidoCentavos` deducts the order's own total in `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, and `AGUARDANDO_FINANCEIRO`. The last status excludes the order from its own reserved amount.
- `src/app/create-app.ts` passes the ERP client to `OrdersService`.

## Resulting behavior

- The available credit is the credit limit minus the unpaid ERP receivables minus the unbilled orders, and may be negative. The client list and profile share the calculation with the order. While the order awaits finance, its own reservation is applied in the after-order amount.
- A sent order counts as unbilled until a saved ERP receivable references its order number, regardless of the receivable's client or payment status. Sent orders without an ERP number continue to reserve credit. `ENVIANDO`, `AGUARDANDO_FINANCEIRO`, and `APROVADO` also reserve credit. The live check also uses ERP invoice numbers found in its current read.
- `disponivelAposPedidoCentavos` is the available credit minus the order total in `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, and `AGUARDANDO_FINANCEIRO`. It equals available credit in the other statuses.
- The credit check runs only on an order in `ENVIANDO`, which BACK-08 locks and reconciles first; any other status fails with `PedidoNaoEstaEnviandoError` without calling the ERP. It uses the ERP limit, status, and receivables of the moment, never saves them, and does not deduct the order it checks:
  - a client that is not `ATIVO` in the ERP, or that the ERP no longer has (404), gives `CLIENTE_NAO_ATIVO` with its status (`BLOQUEADO`, `INATIVO`, or `NAO_ENCONTRADO_NO_ERP`), without reading the receivables and without changing the order;
  - a total less than or equal to the available credit can be sent, with an excess of 0, and the order stays in `ENVIANDO`;
  - with an active client and an approval newer than any draft transition, the order can send with positive excess and no new history entry. A sending retry preserves the approval. The US-008 flow owns persistence of the approved total;
  - a greater total without valid finance approval gives `CREDITO_INSUFICIENTE`, with the credit position, the total, and the excess, and the check moves the order to `BLOQUEADO_POR_CREDITO` with one history entry from `ENVIANDO` by the user and the reason "Total acima do limite disponível" (RN-03); BACK-08 only answers 422;
  - when the order leaves `ENVIANDO` or a new attempt changes `atualizadoEm` during the ERP read, the check raises `PedidoNaoEstaEnviandoError` and leaves status and history intact;
  - an unavailable ERP, its usage limit, or any other ERP refusal throws `CreditoNaoConferidoError`, and the order does not change.

## Differences from the original task

- The finance decision of 2026-12-02 reserves credit in AGUARDANDO_FINANCEIRO and APROVADO. For the order awaiting finance, the profile includes its reservation in available credit and the order screen applies it in disponivelAposPedidoCentavos. The order's credit position before its own total therefore differs from the profile by that reservation.
- Finance approval is inferred from history. The US-008 backend owns persisting and enforcing the approved amount. Enable the finance send path only with that enforcement in place.

## Impact

- API: `CreditPosition` gains `pedidosNaoFaturadosCentavos`, and its open and overdue amounts may be negative, in `GET /clientes/{id}` and every order response; the available credit in `GET /clientes`, `GET /clientes/{id}`, and the order may be lower than before, by the unbilled orders. No new route.
- Database: no migration. The change reads `Pedido.status`, `Pedido.numeroErp`, `Pedido.totalCentavos`, and `Titulo.pedidoErp`.
- ERP: each check makes one `getCliente` call and one `listTitulos` call per page of 50 receivables, sharing the usage limit with the hourly sync (RN-15). No call is made outside the check.
- Code ownership: `src/modules/sync/` (import only), `src/modules/orders/`, and `src/shared/erp/` are in `CODEOWNERS`.
- Downstream: BACK-08 calls `conferirCredito` and turns `CreditoNaoConferidoError` into 503 `CREDITO_NAO_CONFERIDO`; FRONT-05 shows `pedidosNaoFaturadosCentavos`.
- Security: no logs were added; responses gain only an amount in cents.

## Validations executed

Run on 2026-12-01 on branch `feat/orderCreditCheck`:

- Contract Red: `pnpm exec vitest run src/shared/credit` → 4 failed, 14 passed (the field did not exist); the credit note test failed on the minimum of 0. Contract Green: `pnpm test` → 61 files, 833 tests passed; `pnpm test:integration` → 7 files, 77 tests passed.
- Implementation Red: `pnpm test` → 33 failed (`conferirCredito is not a function`, `somarPedidosNaoFaturados is not a function`, `Cannot find module './erp-receivables.js'`, and available credits without the deduction); `pnpm test:integration src/modules/orders/orders-credit.integration.test.ts` → 4 failed (`expected 2000000 to be 1700000`, `service.conferirCredito is not a function`).
- Implementation Green: `pnpm test` → 63 files, 876 tests passed; `pnpm test:integration src/modules/orders/orders-credit.integration.test.ts` → 4 passed.
- Refactor: no behavior change (shared types reused in `customers`), plus unit tests of the shared queries.
- `pnpm format:check`: passed.
- `pnpm verify` (typecheck, lint, tests, architecture, `openspec validate --all --strict`, `openapi:check`, skills check): passed; 63 files, 876 tests.
- `pnpm test:coverage`: passed; 879 tests; `src/shared` 99.32% statements, 95.51% branches, 98.9% functions, 99.64% lines. A first run timed out on three unrelated tests (`create-app.test.ts` sign-in limit and `run-diagnosis.test.ts`) under load; the rerun passed.
- `pnpm test:integration`: passed; 8 files, 81 tests.
- `pnpm build`: passed.
- `openspec validate add-order-credit-check --strict`: valid.
- `pnpm test:container`: not applicable; no migration, Docker, or runtime delivery change.
- After the PM's answers of 2026-12-01 (the check only on `ENVIANDO`, and the block): Red `pnpm exec vitest run src/modules/orders/orders-credit.test.ts` → 6 failed, 29 passed (`PedidoNaoEstaEnviandoError` did not exist; `expected 'ENVIANDO' to be 'BLOQUEADO_POR_CREDITO'`), and `pnpm test:integration src/modules/orders/orders-credit.integration.test.ts` → 1 failed, 3 passed. Green: `pnpm test` → 64 files, 886 tests passed; `pnpm test:integration` → 8 files, 81 tests passed. Then `pnpm format:check` passed; `pnpm verify` passed (64 files, 886 tests; OpenSpec 15 passed, 0 failed); `pnpm test:coverage` passed (886 tests; `src/shared` 99.32% statements, 95.51% branches, 98.9% functions, 99.64% lines); `pnpm build` passed; `openspec validate add-order-credit-check --strict` is valid.

### PM review follow-up (2026-12-02)

- First Red: `pnpm exec vitest run src/shared/credit/available-credit.test.ts src/shared/credit/unpaid-receivables.test.ts` → 4 failed, 18 passed. Green → 22 passed.
- Second Red: `pnpm exec vitest run src/modules/orders/orders-credit.test.ts` → 4 failed, 37 passed. Green → 41 passed. After refactoring, the focused order and OpenAPI runs passed 50 tests.
- `pnpm format:check` → all matched files use Prettier code style.
- `pnpm verify` → 64 files and 896 tests passed, 3 architecture tests passed, 15 OpenSpec items passed, and the OpenAPI and agent skill checks passed.
- `pnpm test:coverage` → 896 tests passed, with 99.65% line coverage in the configured coverage scope.
- `pnpm build` → exit 0.
- `pnpm test:integration` → 8 files and 81 tests passed with PostgreSQL, including the four BACK-07 tests with a simulated ERP.
- The real ERP run below is historical evidence from the previous implementation revision.

### Concurrency review follow-up

- Red and Green used the same command: `pnpm test:integration src/modules/orders/orders-credit.integration.test.ts -t 'retains a reservation|leaves a newer sending attempt'`.
- Red: both assertions failed. The sync timing cleared the reservation and authorized sending. The stale attempt wrote a block and added a history entry.
- Green: both regressions passed, with four unrelated tests skipped by the filter. The new order timestamp and history remained intact.
- `pnpm exec vitest run src/shared/credit/available-credit.test.ts src/modules/orders/orders-credit.test.ts` → 62 passed, including the sent order number selector and the unrelated client's failed sending.
- `pnpm test:coverage` → 898 tests passed, with 99.65% line coverage in the configured coverage scope.

- Final `pnpm format:check` and `pnpm build` passed. `pnpm verify` passed with 898 tests in 64 files, 3 architecture tests, 15 valid OpenSpec items, and the OpenAPI and agent skill checks.
- Full `pnpm test:integration` → 83 passed in 8 files, including both concurrency regressions.

### Check with real data (task 6.4)

On 2026-12-01 the API ran locally against the ERP; its first sync ended `SUCESSO` for clients, products, and receivables. With an `ATIVO` client of Patrícia's portfolio that has open and overdue ERP receivables:

- After Patrícia opened a draft and set one product, `GET /pedidos/{id}`, `GET /clientes/{id}`, and `GET /clientes` showed the same credit position (limit, open, overdue, no unbilled orders, and available credit), and `disponivelAposPedidoCentavos` was the available credit minus the total.
- `conferirCredito` with the real ERP client answered `podeEnviar: true`, `CLIENTE_NAO_ATIVO` not raised, an excess of 0, and an available credit equal to the one saved by the sync.
- With the same order marked `ENVIADO_AO_ERP` with an ERP number no receivable mentions (local database only), `pedidosNaoFaturadosCentavos` was the order total, the available credit dropped by exactly that total, and `disponivelAposPedidoCentavos` equaled the available credit. The order was then put back in `RASCUNHO`.
- The block, with the real ERP: the same order, put in `ENVIANDO` with a total one cent above its available credit (local database only), was checked with the real ERP client: `CREDITO_INSUFICIENTE` with an excess of 1, status `BLOQUEADO_POR_CREDITO`, and one history entry from `ENVIANDO` to `BLOQUEADO_POR_CREDITO` by the order's user with the reason "Total acima do limite disponível". The order and its history were then restored.

### Verification after integrating develop

- `pnpm format:check`, `pnpm build`, and `git diff --check` passed.
- `pnpm verify` → 939 tests in 66 files, 3 architecture tests, 15 valid OpenSpec artifacts, and OpenAPI and agent skill checks passed.
- `pnpm test:coverage` → 939 tests passed and 99.65% line coverage in the configured scope.
- `pnpm test:integration` → 98 tests passed in 9 files, including all six BACK-07 PostgreSQL tests.

## Related artifacts

- Implementation pull request: [#34](https://github.com/citi-onboarding/backend-pta-squad-safira/pull/34), open for review.

- Proposal: `openspec/changes/add-order-credit-check/proposal.md`
- Specifications: `openspec/changes/add-order-credit-check/specs/order-credit-check/spec.md`, `specs/customer-profile/spec.md`, `specs/customer-search/spec.md`, and `specs/order-assembly/spec.md` (MODIFIED "Reading an order")
- Design: `openspec/changes/add-order-credit-check/design.md`
- Tasks: `openspec/changes/add-order-credit-check/tasks.md`
- ADR: `docs/adr/0005-available-credit-deducts-unbilled-orders.md`

## Usage

- Screens: `credito.pedidosNaoFaturadosCentavos` in `GET /clientes/{id}` and in the order shows how much the unbilled orders take from the limit.
- BACK-08: put the order in `ENVIANDO` and reconcile it, then `await ordersService.conferirCredito(pedidoId, usuarioId)`; send only when `podeEnviar` is `true`; on `CREDITO_INSUFICIENTE` answer 422 (the order is already `BLOQUEADO_POR_CREDITO`); on `CLIENTE_NAO_ATIVO` return the order to its previous status (RN-02); map `CreditoNaoConferidoError` to 503 `CREDITO_NAO_CONFERIDO`; `PedidoNaoEstaEnviandoError` means the order was not, or is no longer, in `ENVIANDO`.
- Manual check: use clients synchronized from the ERP; the seed clients C9001 and C9002 are not in the ERP and become inactive after the first full sync.

## Implementation notes

- BACK-08 must advance atualizadoEm for every sending attempt, including a retry that remains in ENVIANDO, and store the ERP order number as String(numero). Its sending lock needs to accept APROVADO when US-008 is integrated.
- The PM-approved global invoice number still releases an order when an ERP receivable is stored under a different client code. That receivable can be absent from the checked client's live ERP response.
- FRONT-05 should clamp the usedPercent display to 0–100 and handle a zero credit limit.

- The rule of `disponivelAposPedidoCentavos` is recorded as `MODIFIED Requirement: Reading an order` in `specs/order-assembly/spec.md`, without editing the `add-order-assembly` (BACK-06) artifacts; `add-order-assembly` is archived first, and this change's archive then replaces the requirement (PM decision of 2026-12-01).
- `orders-test-doubles.ts` (BACK-06) gained only the three new repository methods (unbilled orders, invoiced order numbers, and the block); the simulated ERP is in `orders-credit-test-doubles.ts`.
- A receivable whose installment the ERP writes in an unknown form keeps installment 0 in the check: its amount still uses credit.
- Orders in `ERRO_DE_ENVIO` are not deducted, as the PM's formula says: such an order has no ERP number, so counting it would count it twice once it became a receivable. BACK-08 resends it with the same key (RN-07).
- The check uses the saved order total. When prices change, BACK-08 saves the new prices on the items and answers `PRECOS_MUDARAM`; the next sending runs the check again with the new total.
- The row in `docs/changes/README.md` is added after the merge, as that index asks.
