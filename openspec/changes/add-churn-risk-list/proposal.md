## Why

DATA-06 will write a churn risk for every active client each week, but a risk only helps if someone acts on it (S3T05, FRONT-10; US-027, US-004, RN-08, RN-18, RN-20). The sales manager needs the list of clients in the high and medium bands to chase the right salesperson, a way to record that the salesperson already contacted the client, and the risk on each client profile instead of the "appears here when calculated" text. The manager's app (MOB-02, S3T13) and the salesperson's home screen (E02) use the same list, so the contract comes first.

## What Changes

- Add `GET /clientes-em-risco?vendedor=&segmento=` (US-027): the `ATIVO` clients of the **latest calculation** (the rows with the largest `calculadoEm`), only the `ALTO` and `MEDIO` bands, highest risk first. A client that became blocked or inactive, or that is missing from the latest calculation, does not appear through an older row.
  - Response `ChurnRiskList { calculadoEm, segmentos, vendedores, itens }`. Each `ChurnRiskListItem` carries `riscoId`, `cliente { id, codigoErp, razaoSocial, segmento }`, `codigoVendedor`, `vendedorNome`, `faixa`, `motivoPrincipal`, `calculadoEm`, `ultimaCompraEm`, `faturamento12MesesCentavos`, `contato`, `prazoContato`, and `contatoAtrasado`.
  - "Last purchase" and "Revenue (12 months)" come from the receivables (`Titulo`), never from the dashboard's orders placed (RN-17, RN-18).
  - Contact deadline (question 20, answered by DistriLux on 2026-12-08): a high-risk client must be contacted within 2 business days (Monday to Friday, no holidays) counted from the first calculation of its current run in `ALTO`. Medium risk has no deadline.
  - Roles: `GERENTE` and `FINANCEIRO` see every portfolio; `VENDEDOR` sees only their own portfolio (RN-08) and cannot send `vendedor`; `ADMINISTRADOR` gets 403.
- Add `POST /clientes-em-risco/{riscoId}/contato` (US-027 criterion 3, `GERENTE` only): records the contact time and user on the current calculation and returns the updated item. 409 `CONTATO_JA_REGISTRADO` when the risk already has a contact, 409 `RISCO_DESATUALIZADO` when the risk is not an item of the current list (not the client's newest calculation, outside the latest calculation, `BAIXO`, or a client no longer `ATIVO`), and 404.
- `CustomerProfile` (`GET /clientes/{id}`) gains `risco { faixa, motivoPrincipal, calculadoEm } | null`: the client's most recent calculation, `BAIXO` included (RN-20, US-004).
- The weekly summary's churn-risk counts (`GET /painel/semana`, `clientesEmRisco`) follow the list's rule: only the latest calculation and only `ATIVO` clients, so the card and the list show the same numbers.
- The seed gains client C9005 "Elétrica Exemplo Ltda" (`ATIVO`, Patrícia Lins, Recife/PE, Revenda) and a calculation with `versaoModelo = "seed"`: C9001 `ALTO` and C9005 `MEDIO`. C9002 is blocked and gets no risk. Juliana's C9003 and C9004 (added by `seed-second-salesperson`) get no seed risk either, so her list is empty and Patrícia's new client is C9005. The seed also gains a few ERP receivables for C9001 and C9005, so the list shows a revenue and a last purchase that match the reasons (the seed has no receivables today).
- This first pull request publishes the contract only. The routes, the service, and the seed come in a second pull request stacked on it; until then `risco` is always `null` in the client profile.

## Capabilities

### New Capabilities

- `churn-risk-list`: the list of clients at high and medium churn risk with filters, revenue and last purchase from receivables, the contact deadline, and the contact record.

### Modified Capabilities

- `customer-profile`: the profile shows the client's latest churn risk.
- `sales-dashboard`: the churn-risk counts take only the latest calculation and only active clients.

## Impact

- Business: the manager sees whom to chase and whether the salesperson already called; the deadline makes a late contact visible (question 20).
- API: two new operations (`GET /clientes-em-risco`, `POST /clientes-em-risco/{riscoId}/contato`), the new `ChurnRiskList`, `ChurnRiskListItem`, `ChurnRiskContact`, `ChurnRiskContactProblem`, and `CustomerChurnRisk` components, a new required nullable `risco` field in `CustomerProfile` (additive for readers), and a new description of `WeeklySummary.clientesEmRisco` (same shape).
- Database: no migration. `RiscoChurn` already has `contatoRegistradoEm` and `contatoRegistradoPorId`. The implementation reads `RiscoChurn`, `Cliente`, `Titulo`, and `Usuario`, and writes only the two contact columns.
- Security: both routes require a session. The portfolio of a salesperson is decided by the server from the session, never by the query. The sales manager writes a contact for any client, and a salesperson only for a client of their portfolio.
- Observability: no new log lines; no client data in logs.
- Documentation: change summary in `docs/changes/add-churn-risk-list.md` at consolidation. The holiday question stays open with DistriLux (`Levar para o cliente.md`) and is recorded there. No ADR expected: the rules are local to this capability and kept in one constant and one function.

## In scope

- Contract pull request: Zod schemas, OpenAPI registration, contract tests, `risco: null` in the client profile, and the regenerated `openapi.json`.
- Implementation pull request: `risk` module (router, service, repository), `addBusinessDays` in `src/shared/credit/business-date.ts`, the risk in the client profile, the dashboard counts, the seed, and unit, route, and PostgreSQL integration tests.

## Non-goals

- The portal screen (web change `add-churn-risk-screen`), the app tab (MOB-02), and the salesperson's screen (E02).
- Editing or deleting a contact, and a contact history.
- Holidays in the business-day count, and a different deadline per segment.
- Computing the risk itself (DATA-06).
