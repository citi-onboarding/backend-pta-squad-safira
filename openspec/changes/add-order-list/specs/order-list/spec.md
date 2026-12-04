## ADDED Requirements

### Requirement: Access to the order list

The order list SHALL require a session; a request without one MUST receive 401. Salespeople with a salesperson code, the sales manager, and the finance role SHALL list orders. The administrator and a salesperson without a salesperson code MUST receive 403. Every 400, 401, and 403 answer SHALL be an RFC 9457 Problem Details body.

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

A salesperson SHALL list only orders of clients in their own portfolio (RN-08), and the `codigoVendedor` filter MUST be ignored for them. The sales manager and the finance role SHALL list orders of every portfolio and MAY filter by `codigoVendedor`; an empty `codigoVendedor` SHALL list every portfolio.

#### Scenario: Salesperson sends another salesperson's code

- **WHEN** salesperson V01 lists orders with `codigoVendedor=V02`
- **THEN** the system responds 200 with only orders of V01's clients

#### Scenario: Sales manager filters by salesperson

- **WHEN** the sales manager lists orders with `codigoVendedor=V02`
- **THEN** the system responds 200 with only orders of V02's clients

#### Scenario: Finance lists every portfolio

- **WHEN** a finance user lists orders without `codigoVendedor`
- **THEN** the system responds 200 with orders of every portfolio

### Requirement: Order list filters

The order list SHALL accept the optional query parameters `busca`, `status`, `codigoVendedor`, and `pagina`, and they SHALL combine. `busca` SHALL match orders whose client company name, ERP code, or CNPJ contains the term, ignoring case and CNPJ punctuation; an empty `busca` SHALL not filter. `status` SHALL match one order status. A `status` outside the order status values, a `busca` or `codigoVendedor` longer than 100 characters, a `pagina` that is not a whole number from 1 to 10000, or an unknown query parameter MUST answer 400.

#### Scenario: Search by CNPJ with punctuation

- **WHEN** a user lists orders with `busca=11.222.333/0001-81`
- **THEN** the system responds 200 with the orders of the client whose CNPJ is 11222333000181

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

The order list SHALL answer `{ itens, total, pagina, tamanhoPagina }`, with `tamanhoPagina` always 25, `total` the number of matching orders, and at most 25 `itens`. The orders SHALL be ordered by creation time, newest first, and orders created at the same time by id ascending. A page past the last one SHALL answer 200 with no `itens`, the real `total`, and the requested `pagina`, as the client search does. Each item SHALL carry `id`, `numero`, `cliente { id, codigoErp, razaoSocial }`, `vendedor { codigoVendedor, nome }` (`nome` null when no active salesperson user has the code), `criadoEm`, `status`, `numeroErp` (null until the ERP returns an order number), and `totalCentavos`.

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

- **WHEN** a user lists orders with `busca=%20%20` or `codigoVendedor=%20%20`
- **THEN** the system responds as if the parameter were omitted
