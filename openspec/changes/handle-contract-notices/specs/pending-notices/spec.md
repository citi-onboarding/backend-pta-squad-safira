## Purpose

Gives the sales manager one list, read the same way by the portal and the app, of the contract notices still waiting for a decision and the orders waiting for finance for too long (US-022, US-017).

## ADDED Requirements

### Requirement: Manager-only notices

`GET /avisos` SHALL require an authenticated session and the `GERENTE` role (PRD 4.2). A request without a session MUST receive 401, and a user with any other role MUST receive 403, both in Problem Details format. The query MUST accept no parameters: an unknown parameter MUST return 400.

#### Scenario: Sales manager reads the notices

- **WHEN** a user with a `GERENTE` session requests `GET /avisos`
- **THEN** the response is 200 with `{ contratos, pedidos }`

#### Scenario: Request without a session

- **WHEN** a request without a session calls `GET /avisos`
- **THEN** the response is 401 in Problem Details format

#### Scenario: Other roles are forbidden

- **WHEN** a user with a `VENDEDOR`, `FINANCEIRO`, or `ADMINISTRADOR` session calls `GET /avisos`
- **THEN** the response is 403 in Problem Details format

#### Scenario: Unknown query parameter

- **WHEN** a sales manager requests `GET /avisos?page=1`
- **THEN** the response is 400 in Problem Details format

### Requirement: Contract notices to handle

`contratos` SHALL list every contract whose current `situacao` is `AVISAR` or `PRAZO_DE_AVISO_VENCIDO` and whose notice is not handled (`avisoTratadoEm` null). Each item SHALL have the same fields and values as the same contract in `GET /contratos` at the same moment, and the list SHALL use its order: ascending `dataLimiteAviso`, then ascending `numero`. A handled notice MUST NOT come back, even when the contract later moves from `AVISAR` to `PRAZO_DE_AVISO_VENCIDO`.

#### Scenario: Only unhandled notices in the two statuses

- **WHEN** one contract of each status exists and a second `AVISAR` contract has a handled notice
- **THEN** `contratos` holds exactly the unhandled `AVISAR` and the `PRAZO_DE_AVISO_VENCIDO` contracts

#### Scenario: Same order and fields as the contract list

- **WHEN** two unhandled `AVISAR` contracts share a deadline and an unhandled `PRAZO_DE_AVISO_VENCIDO` contract has an earlier one
- **THEN** `contratos` lists the `PRAZO_DE_AVISO_VENCIDO` contract first and the other two by `numero`, each equal to its item in `GET /contratos`

#### Scenario: Handled notice whose deadline then passes

- **WHEN** a manager handles an `AVISAR` notice and the contract is read again after its notice deadline, while its term continues
- **THEN** the contract is `PRAZO_DE_AVISO_VENCIDO` in `GET /contratos` and absent from `contratos`

#### Scenario: Seeded notices

- **WHEN** the seed has run in a fresh development database and a sales manager reads the notices on the same Recife date
- **THEN** `contratos` holds `CT-SEED-03` (`PRAZO_DE_AVISO_VENCIDO`) and then `CT-SEED-02` (`AVISAR`), the earlier deadline first

### Requirement: Orders waiting for finance

`pedidos` SHALL list every order in `AGUARDANDO_FINANCEIRO` that has waited more than one business day. An order waits from the last time it entered `AGUARDANDO_FINANCEIRO`, as recorded in its status history; the Recife calendar date of that time is its start date. An order without such an entry in its history SHALL NOT be listed. Business days SHALL be Monday to Friday, without holidays, counted from the day after the start date; the order SHALL appear from the second business day after its start date. Each item SHALL contain `id`, `numero`, `cliente: { id, codigoErp, razaoSocial }`, `vendedor: { id, nome }`, `totalCentavos`, and `aguardandoDesde` (full ISO date-time), ordered by ascending `aguardandoDesde`, then ascending `numero`. An order leaves the list when its status changes; it is never marked as handled.

#### Scenario: One business day is not enough

- **WHEN** an order entered `AGUARDANDO_FINANCEIRO` on a Friday and the notices are read on the next Monday
- **THEN** `pedidos` does not include the order

#### Scenario: Two business days with a weekend between them

- **WHEN** an order entered `AGUARDANDO_FINANCEIRO` on a Friday and the notices are read on the next Tuesday
- **THEN** `pedidos` includes the order with its client, salesperson, total, and `aguardandoDesde`

#### Scenario: Recife date of the start

- **WHEN** an order entered `AGUARDANDO_FINANCEIRO` at `2026-12-04T02:30:00Z` (Thursday `2026-12-03` in Recife, Friday in UTC) and the notices are read on Monday `2026-12-07` in Recife
- **THEN** `pedidos` includes the order, because Monday is the second business day after Thursday

#### Scenario: Recife date of today

- **WHEN** an order entered `AGUARDANDO_FINANCEIRO` on Friday `2026-12-04` in Recife and the notices are read at `2026-12-08T02:00:00Z` (Monday `2026-12-07` in Recife)
- **THEN** `pedidos` does not include the order

#### Scenario: Finance decided

- **WHEN** two orders waited more than one business day in `AGUARDANDO_FINANCEIRO`, and finance then made one `APROVADO` and the other `RECUSADO`
- **THEN** `pedidos` does not include it

#### Scenario: Other statuses

- **WHEN** orders in `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, and `ENVIADO_AO_ERP` entered their status a week ago
- **THEN** `pedidos` is empty

#### Scenario: Order without history

- **WHEN** an order is in `AGUARDANDO_FINANCEIRO`, was created a week ago, and has no status history entry
- **THEN** `pedidos` does not include it

#### Scenario: Oldest wait first

- **WHEN** two orders have waited more than one business day, the second one longer
- **THEN** `pedidos` lists the second order first

### Requirement: Published notices contract

The OpenAPI document SHALL publish `GET /avisos` with its response schema (200) and its errors (400, 401, 403) in Problem Details format (`application/problem+json`), with a schema-valid example.

#### Scenario: Generated notices definition

- **WHEN** a consumer reads `openapi.json`
- **THEN** it describes `GET /avisos` with 200, and 400, 401, and 403 as Problem Details, and the example validates against the runtime response schema
