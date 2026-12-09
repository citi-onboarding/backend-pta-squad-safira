# Design: Churn-risk list

## Context

- `RiscoChurn` exists since the domain data model: `clienteId`, `calculadoEm`, `probabilidade` (0 to 1), `faixa` (`ALTO`, `MEDIO`, `BAIXO`), `motivoPrincipal`, `versaoModelo`, `contatoRegistradoEm`, and `contatoRegistradoPorId`, unique on `(clienteId, calculadoEm)`. DATA-06 (S3T06) will write one new row per `ATIVO` client each week, all rows of one calculation with the same `calculadoEm`, so `contatoRegistradoEm` starts empty on every calculation.
- `GET /painel/semana` publishes `clientesEmRisco { alto, medio, calculadoEm }`. Its query takes each client's newest row from any calculation and any client status, so a blocked client, or one left out of the latest calculation, is still counted.
- `GET /clientes/{id}` publishes `CustomerProfile`. Its `ultimoPedidoEm` is the latest `Titulo.emissao` of either origin (RN-17).
- `codigoVendedor` holds the salesperson's name in the ERP ("Patrícia Lins"); the portal user's name comes from the active user with that code, or `null`.
- `src/shared/credit/business-date.ts` has `businessDate` (America/Recife) and `daysBetween`; there is no business-day count yet.
- The other routes publish 400, 401, and 403 with a description only, and the coded errors as Problem Details with `codigo`.

## Goals / Non-Goals

Goals: a contract the web screen, the manager's app (MOB-02), and E02 can mock, and the rules for the implementation. Non-goals: the route and the service (second pull request), and computing the risk (DATA-06).

## Decisions

### Contract first, two pull requests

The contract goes to `develop` alone, so S3T13 (MOB-02) and the web screen start with a mock. The routes are not mounted in the application until the second pull request, which is stacked on the first and does not repeat it. Until then `CustomerProfile.risco` is always `null`, as BACK-07 did with `pedidosNaoFaturadosCentavos`.

### A new `risk` module

Mounted at `/clientes-em-risco`, following `src/modules/dashboard/` (router, service, repository, openapi, schemas). Modules do not import modules, so the client profile reads its own risk in `customers`, and the dashboard keeps its own count query. Only `src/shared` is shared (`clientPortfolioFilter`, `businessDate`, the future `addBusinessDays`).

### "Latest calculation" is global

The list uses the rows whose `calculadoEm` equals the largest `calculadoEm` in the table, not each client's newest row. A client left out of the latest calculation (blocked, inactive, or not yet scored) does not appear with an old risk, and the list, the dashboard count, and the app always talk about the same calculation. The client must also be `ATIVO` now, because the ERP sync can block a client between two weekly calculations. Rejected: each client's newest row (today's dashboard rule), because it shows stale risks of clients the model no longer scores.

### Query

- `vendedor` and `segmento`: trimmed free text, at most 100 characters, exact match; empty is the same as absent. Free text because the ERP writes names as codes and segment labels as text. The client sends values URL-encoded.
- A salesperson who sends a non-empty `vendedor` gets 403, as in `GET /pedidos`: the screen hides the filter for them and a salesperson can never widen their portfolio (RN-08). A salesperson's portfolio comes from the session.
- Strict query: any other parameter answers 400. No page: the list of one calculation is a few dozen clients at DistriLux's volume, the card asks for one query for the whole list, and the screen pages 25 at a time and filters "late contact only" in the browser.

### Response

- `ChurnRiskList { calculadoEm, segmentos, vendedores, itens }`. `calculadoEm` is the latest calculation time or `null`.
- `segmentos` and `vendedores` are the filter choices: the distinct values of the clients of the latest calculation in the high and medium bands, within the user's portfolio, **before** the `vendedor` and `segmento` filters, so a chosen filter does not empty the other choices. `segmentos` is sorted; `vendedores` is `[{ codigoVendedor, nome }]` sorted by `codigoVendedor`. **`vendedores` is not in the DocuData card.** It was added because the card asks for a salesperson filter on the screen and no other route lists the salespeople of the risk list (`GET /pedidos/vendedores` lists only salespeople with portal orders). To be confirmed by the reviewer and the PM.
- `ChurnRiskListItem`: the card's fields, unchanged. `probabilidade` is not published; it only orders the list.
- Order: `ALTO` before `MEDIO`, larger `probabilidade` first, then `razaoSocial`, then client id, so equal risks always come in the same order.
- `ultimaCompraEm` is a calendar date (`YYYY-MM-DD`), as the card asks; the profile's `ultimoPedidoEm` stays a date-time. Both come from the same receivables rule (largest `emissao`), so the list and the profile show the same day.
- `faturamento12MesesCentavos` has no minimum: an unpaid ERP credit note is a negative receivable (the decision on the dashboard sums), and a minimum would turn it into a 500.
- `contato { em, porNome } | null`: the most recent contact of the client from any calculation, because each weekly calculation creates a new row with an empty contact.

### Contact

- `POST /clientes-em-risco/{riscoId}/contato`, no body, `GERENTE` only. It writes `contatoRegistradoEm` (server time) and `contatoRegistradoPorId` (session user) on that row and returns the updated `ChurnRiskListItem`.
- 409 `CONTATO_JA_REGISTRADO` when the row already has a contact; the first one is kept. 409 `RISCO_DESATUALIZADO` when the row is not an item of the current list: not the client's newest calculation, outside the latest calculation, in the `BAIXO` band, or of a client no longer `ATIVO`. A screen opened before a new calculation or a status change cannot mark a risk the list no longer shows, and the answer is always a list item (`ALTO` or `MEDIO`). The card names only the first case; the other three were found in the review of PR #48, where the response could not represent them. 404 when the row does not exist. The write is conditional on an empty contact, so two simultaneous clicks record one contact and the second answers `CONTATO_JA_REGISTRADO`.
- The check and the write are one conditional `UPDATE`: the row must still be in the latest calculation, be the client's newest row, be `ALTO` or `MEDIO`, belong to an `ATIVO` client, and have no contact. When it writes nothing, the service reads the risk again to answer the right `codigo`. The answer is read by the risk id, so it always describes the row that was written.
- The web shows its own text for each `codigo` ("O contato deste cliente já foi registrado." and "O risco foi recalculado. Atualize a lista."); `detail` is English for developers.

### Contact outcome (question 20, answered on 2026-12-08)

- DistriLux answered on 2026-12-08: the salesperson tries the contact within two business days of the alert, finds out why the client buys less, and records the outcome and the next action. The route now accepts `VENDEDOR` (own portfolio only; another portfolio's client answers 404, RN-08) besides `GERENTE`, and takes a body with `resultado` and `proximaAcao`.
- `resultado` is the `ResultadoContato` enum: `VAI_VOLTAR_A_COMPRAR`, `SEM_INTERESSE`, `PROBLEMA_COM_A_DISTRILUX`, `SEM_RESPOSTA`, `CLIENTE_PERDIDO`. Question 18 says the salesperson marks the client as lost after checking; `CLIENTE_PERDIDO` is that mark, so no separate route is needed. The list of outcomes is a PM decision to confirm with DistriLux.
- The two new columns are nullable: contacts recorded before the answer have no outcome. One contact per risk row stays the rule.

### Contact deadline (question 20)

- `PRAZO_CONTATO_DIAS_UTEIS = 2` in one constant and `addBusinessDays(date, days)` in `src/shared/credit/business-date.ts`, Monday to Friday, no holidays. E07 reuses the function for "1 business day".
- The run is the client's consecutive calculations in `ALTO`, newest first. It ends at the first calculation (a distinct `calculadoEm` of `RiscoChurn`) in which the client has a row in another band or no row at all, so a client left out of a week (for example while blocked) starts a new run, as the card's "weekly calculations in a row" asks (review of PR #53). While a real calculation exists, rows with `versaoModelo = VERSAO_MODELO_SEED` are ignored, so the first real run does not inherit the seed's start. The deadline counts from the calculation date (America/Recife) of the oldest row of the run, so it does not restart every week.
- `VERSAO_MODELO_SEED = "seed"` lives in `src/shared/churn/model-version.ts`: the seed writes it, the list reads it, and S3T06 can use it to tell seed rows from real ones.
- Late: today (America/Recife) after the deadline and no contact with `contatoRegistradoEm` on or after the start of the run. The deadline day itself is not late.
- `MEDIO`: `prazoContato` null, `contatoAtrasado` false.

### Revenue and last purchase

Revenue is the sum of `Titulo.valorCentavos` with `emissao` from today minus 365 days to today (America/Recife), both edges included, both origins, any payment status; last purchase is the largest `emissao`, the same rule as the profile's `ultimoPedidoEm` (review of PR #53: the PM keeps one rule for the list and the profile; a per-order rule would be a question for the PM and a task of its own, for both). Including the day exactly 365 days before follows the card, which asks for tests on the 365-day edges: the window starts 365 days before today (`addDays` in `src/shared/credit/business-date.ts`), which is not always the same date last year (a leap day in between moves it by one day). The RN-17 cutoff between spreadsheet and ERP is applied when receivables are written, as for `ultimoPedidoEm`, so no origin filter is needed and no receivable counts twice (`numero` + `parcela` is unique). Never `vendasCentavos` or the dashboard's orders-placed query: churn uses revenue (RN-17, RN-18; Sprint 3 planning, "Vendas ≠ faturamento"). One query computes every item, with no query per client.

### Seed

C9005 "Elétrica Exemplo Ltda" (`ATIVO`, Patrícia Lins, Recife/PE, Revenda) and one calculation with `versaoModelo = "seed"` dated the day the seed runs: C9001 `ALTO` ("Está há 75 dias sem comprar.") and C9005 `MEDIO` ("Comprou 40% menos nos últimos 3 meses."). C9002 is blocked and gets no risk. Juliana's C9003 and C9004 (added by `seed-second-salesperson`) get no seed risk either, so her list is empty and Patrícia's new client is C9005. **Not in the card:** a few ERP receivables for C9001 (last issue 75 days before the seed date) and C9005, because the seed has no receivables and the card's "done when" asks for revenue and last purchase on screen. The seed writes its calculation only while no real calculation (`versaoModelo` other than `"seed"`) exists, so running it on a database that S3T06 already scored never hides the real list behind a newer seed calculation.

## Risks / Trade-offs

- [The seed calculation is dated the day the seed runs, and S3T06 skips the weekly calculation when one is newer than 6 days] → only local and test databases run the seed; S3T06 can ignore `versaoModelo = "seed"` when checking, to be agreed with the S3T06 author.
- [Holidays are not counted] → one function and one constant; the question is with DistriLux (`Levar para o cliente.md`).
- [No paging] → acceptable at DistriLux's volume; a page can be added later as an optional parameter without breaking readers.
- [`vendedores` is an addition to the card] → additive; removable before the implementation if the PM prefers another source.

## Migration Plan

No migration. Deploy the contract, then the implementation; `risco` changes from always `null` to the real value without changing its type.

Archive order: the `sales-dashboard` delta modifies "Churn-risk counts", a requirement that `add-sales-dashboard-api` adds and that is not in `openspec/specs/` yet. Archive this change only after `add-sales-dashboard-api` and `report-weekly-sales`.
