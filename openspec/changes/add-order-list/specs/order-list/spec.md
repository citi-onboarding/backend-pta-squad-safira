## ADDED Requirements

### Requirement: Access to the order list

The order list SHALL require a session; a request without one MUST receive 401. Salespeople with a salesperson code, the sales manager, and the finance role SHALL list orders. The administrator, on any call, and a salesperson without a salesperson code MUST receive 403. Every 400, 401, and 403 answer SHALL be an RFC 9457 Problem Details body.

#### Scenario: Request without a session

- **WHEN** a request without a session lists orders
- **THEN** the system responds 401 with a Problem Details body

#### Scenario: Administrator lists orders

- **WHEN** an administrator lists orders
- **THEN** the system responds 403 with a Problem Details body

#### Scenario: Salesperson without a salesperson code

- **WHEN** a salesperson without a salesperson code lists orders
- **THEN** the system responds 403

### Requirement: Portfolio of the order list

A salesperson SHALL list the orders of the clients in their own portfolio (RN-08), whoever created them, including orders the sales manager created for those clients. A salesperson who sends a non-empty `vendedor` filter MUST receive 403. The sales manager and the finance role SHALL list orders of every portfolio and MAY filter by `vendedor`. An empty `vendedor` SHALL be the same as omitting it: every portfolio for the sales manager and finance, the own portfolio for a salesperson.

#### Scenario: Salesperson sees the manager's order for their client

- **WHEN** the sales manager created an order for a client of the salesperson whose ERP name is Patrícia Lins, and that salesperson lists orders
- **THEN** the order is listed, with `criadoPor` the sales manager

#### Scenario: Salesperson sends the salesperson filter

- **WHEN** the salesperson whose ERP name is Patrícia Lins lists orders with `vendedor=Patrícia Lins` or `vendedor=Juliana Freitas`
- **THEN** the system responds 403 with a Problem Details body

#### Scenario: Sales manager filters by salesperson

- **WHEN** the sales manager lists orders with `vendedor=Juliana Freitas`, URL-encoded
- **THEN** the system responds 200 with only orders of the clients whose `codigoVendedor` is Juliana Freitas

#### Scenario: Salesperson sends an empty salesperson filter

- **WHEN** a salesperson lists orders with `vendedor=` or `vendedor=%20%20`
- **THEN** the system responds 200 with the orders of their own portfolio, as if the parameter were omitted

#### Scenario: Finance lists every portfolio

- **WHEN** a finance user lists orders without `vendedor`
- **THEN** the system responds 200 with orders of every portfolio

### Requirement: Order list filters

The order list SHALL accept the optional query parameters `cliente`, `clienteId`, `status`, `vendedor`, and `pagina`, and they SHALL combine. `cliente` SHALL match orders whose client company name, ERP code, or CNPJ contains the term, ignoring case and CNPJ punctuation, with `%` and `_` matched as ordinary characters; an empty `cliente` SHALL not filter. `clienteId` SHALL match the orders of that client; a client the user cannot see SHALL give an empty page. `status` SHALL match one order status. A `status` outside the order status values, a `clienteId` that is not a uuid, a `cliente` or `vendedor` longer than 100 characters, a `pagina` that is not a whole number from 1 to 10000, or an unknown query parameter MUST answer 400.

#### Scenario: Search by CNPJ with punctuation

- **WHEN** a user lists orders with `cliente=11.222.333/0001-81`
- **THEN** the system responds 200 with the orders of the client whose CNPJ is 11222333000181

#### Scenario: Percent sign in the client search

- **WHEN** a user lists orders with `cliente=100%`
- **THEN** only orders of clients whose name, ERP code, or CNPJ contains the text "100%" are listed

#### Scenario: Filter by client id

- **WHEN** a user lists orders with the `clienteId` of a client in their portfolio
- **THEN** every listed order is of that client

#### Scenario: Filter by status

- **WHEN** a user lists orders with `status=RASCUNHO`
- **THEN** every listed order is in RASCUNHO

#### Scenario: Invalid status

- **WHEN** a user lists orders with `status=FATURADO`
- **THEN** the system responds 400 with a Problem Details body

#### Scenario: Page size in the query

- **WHEN** a user lists orders with `tamanhoPagina=100`
- **THEN** the system responds 400

### Requirement: Order list page

The order list SHALL answer `{ itens, total, pagina, tamanhoPagina }`, with `tamanhoPagina` always 25, `total` the number of matching orders, and at most 25 `itens`. The orders SHALL be ordered by creation time, newest first, and orders created at the same time by id ascending. A page past the last one SHALL answer 200 with no `itens`, the real `total`, and the requested `pagina`, as the client search does. Each item SHALL carry `id`, `numero`, `cliente { id, codigoErp, razaoSocial }`, `vendedor { codigoVendedor, nome }` (`nome` null when no active salesperson user has the code), `criadoEm`, `status`, `numeroErp` (null until the ERP returns an order number), `totalCentavos`, and `criadoPor { id, nome }` (the user who opened the draft).

#### Scenario: Newest first

- **WHEN** a user lists orders created on 2026-12-01 and 2026-12-02
- **THEN** the order of 2026-12-02 comes first

#### Scenario: Same creation time

- **WHEN** two orders have the same creation time
- **THEN** they come in the order of their ids

#### Scenario: Second page

- **WHEN** 30 orders match and a user asks for `pagina=2`
- **THEN** the system responds with 5 items, `total` 30, `pagina` 2, and `tamanhoPagina` 25

#### Scenario: Draft order

- **WHEN** an order in RASCUNHO is listed
- **THEN** its `numeroErp` is null

#### Scenario: Page past the last one

- **WHEN** 30 orders match and a user asks for `pagina=3`
- **THEN** the system responds 200 with no items, `total` 30, `pagina` 3, and `tamanhoPagina` 25

#### Scenario: Search with only spaces

- **WHEN** a user lists orders with `cliente=%20%20` or `vendedor=%20%20`
- **THEN** the system responds as if the parameter were omitted

### Requirement: Salespeople of the order list filter

`GET /pedidos/vendedores` SHALL require a session (401 without one) and SHALL answer the sales manager and the finance role 200 with `[{ codigoVendedor, nome }]` (`nome` null when no active salesperson user has the code), the codes they can send as `vendedor`, one entry per `codigoVendedor`, ordered by `codigoVendedor`. The salesperson and the administrator MUST receive 403.

#### Scenario: Manager reads the salespeople

- **WHEN** the sales manager reads `/pedidos/vendedores`
- **THEN** the system responds 200 with each salesperson's `codigoVendedor` and `nome`

#### Scenario: Salesperson reads the salespeople

- **WHEN** a salesperson reads `/pedidos/vendedores`
- **THEN** the system responds 403

#### Scenario: Not read as an order id

- **WHEN** a user reads `/pedidos/vendedores`
- **THEN** the request is never answered as an order with id `vendedores`
