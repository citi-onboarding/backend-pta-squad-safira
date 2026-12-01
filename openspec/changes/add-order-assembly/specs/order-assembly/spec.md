## ADDED Requirements

### Requirement: Access to orders

Every order route SHALL require a session; a request without one MUST be rejected with `401`. Salespeople and the sales manager SHALL open drafts and change items. The finance role SHALL only read orders. The administrator MUST be rejected with `403` on every order route, and the finance role MUST be rejected with `403` when it opens a draft or changes items. A salesperson without a salesperson code MUST be rejected with `403`, as in the client search.

#### Scenario: Request without a session

- **WHEN** a request without a session opens a draft, reads an order, or changes its items
- **THEN** the system responds 401

#### Scenario: Finance or administrator opens a draft or changes items

- **WHEN** a finance user or an administrator opens a draft or changes an order's items
- **THEN** the system responds 403

#### Scenario: Finance reads an order

- **WHEN** a finance user reads an order of any portfolio
- **THEN** the system responds 200 with the order

#### Scenario: Administrator reads an order

- **WHEN** an administrator reads an order
- **THEN** the system responds 403

### Requirement: Orders follow the client portfolio

The system SHALL let a salesperson open drafts, read orders, and change items only for clients whose salesperson code is the salesperson's own code (RN-08). The sales manager and the finance role SHALL reach every portfolio, within the routes their role allows. A client or an order outside the user's portfolio MUST answer `404`, the same as one that does not exist.

#### Scenario: Salesperson opens a draft for a client of another portfolio

- **WHEN** salesperson V01 opens a draft for a client of V02
- **THEN** the system responds 404 and no order is created

#### Scenario: Salesperson reads an order of another portfolio

- **WHEN** salesperson V01 reads, or changes the items of, an order whose client belongs to V02
- **THEN** the system responds 404 and the order does not change

#### Scenario: Sales manager opens a draft for any client

- **WHEN** a sales manager opens a draft for an active client of V02
- **THEN** the system responds 201 with the new draft

### Requirement: Opening an order draft

The system SHALL open an order for a client with status `RASCUNHO`, no items, a total of 0, the next order number, the signed-in user as its creator, and one status history entry from no status to `RASCUNHO` by that user. It SHALL answer `201` with the order. The checks SHALL run in this order: a client outside the portfolio answers `404`; a client that is not `ATIVO` answers `422` with code `CLIENTE_BLOQUEADO` or `CLIENTE_INATIVO`; an existing `RASCUNHO` or `BLOQUEADO_POR_CREDITO` order of the same client created by the same user is returned with `200` and no new order; otherwise a new draft is created. Only an order in `RASCUNHO` or `BLOQUEADO_POR_CREDITO` SHALL be reused, so a client and a user never have two open orders. Two requests at the same time for the same client and user MUST leave a single draft.

#### Scenario: New draft

- **WHEN** salesperson Patrícia opens a draft for her active client C9001, and she has no draft for it
- **THEN** the system responds 201 with an order in `RASCUNHO`, no items, total 0, Patrícia as creator, and one history entry from no status to `RASCUNHO` by Patrícia

#### Scenario: Existing draft is reused

- **WHEN** Patrícia opens a draft for C9001 and she already has a `RASCUNHO` order for C9001
- **THEN** the system responds 200 with that order, and no order is created

#### Scenario: Another user's draft is not reused

- **WHEN** a sales manager opens a draft for C9001 and only Patrícia has a `RASCUNHO` order for it
- **THEN** the system responds 201 with a new draft created by the sales manager

#### Scenario: Order blocked by credit is reused

- **WHEN** Patrícia opens a draft for C9001 and her only order for C9001 is `BLOQUEADO_POR_CREDITO`
- **THEN** the system responds 200 with that order, still `BLOQUEADO_POR_CREDITO`, and no order is created

#### Scenario: Blocked client

- **WHEN** Patrícia opens a draft for her client C9002, whose status is `BLOQUEADO`
- **THEN** the system responds 422 with code `CLIENTE_BLOQUEADO` and no order is created

#### Scenario: Inactive client

- **WHEN** a user opens a draft for a client of their portfolio whose status is `INATIVO`
- **THEN** the system responds 422 with code `CLIENTE_INATIVO` and no order is created

#### Scenario: Two requests at the same time

- **WHEN** Patrícia sends two requests at the same time to open a draft for C9001, with no draft for it
- **THEN** exactly one draft exists for C9001 and Patrícia, and both responses carry its id

#### Scenario: Malformed client id

- **WHEN** a user opens a draft with a `clienteId` that is not a UUID, or without one
- **THEN** the system responds 400

### Requirement: Setting the order items

The system SHALL replace all items of an order with the lines of the request. Lines with the same product SHALL be summed into one line before any other check (RN-06). Each line's unit price SHALL be the product's current table price in the server, and any price in the request MUST be ignored. Each line's subtotal SHALL be its quantity times its unit price, and the order total SHALL be the sum of the subtotals, all in integer cents (RN-13). An empty list SHALL leave the order without items and with a total of 0. The system MUST answer `422`, and change nothing, with code `QUANTIDADE_INVALIDA` and the line's `produtoId` when the quantity of a line, or the summed quantity of a product, is not a whole number from 1 to 9999, with code `LIMITE_DE_ITENS` when the order would have more than 50 lines after the sum, with code `PRODUTO_INATIVO` and the line's `produtoId` when a product is inactive, with code `PRODUTO_NAO_ENCONTRADO` and the line's `produtoId` when a product does not exist, and with code `VALOR_ACIMA_DO_PERMITIDO` when a line's subtotal (with that line's `produtoId`) or the order total would be above 2147483647 cents, the largest amount the database stores. A request whose body does not have the expected shape MUST answer `400`.

#### Scenario: Items with table prices

- **WHEN** Patrícia sets 2 of P9001 (table price 28990) and 10 of P9002 (table price 4750) in her draft for C9001
- **THEN** the system responds 200 with two lines, subtotals 57980 and 47500, and total 105480

#### Scenario: Reopening the order

- **WHEN** Patrícia reads the order after setting its items
- **THEN** the system responds 200 with the same lines and the same total

#### Scenario: Repeated product

- **WHEN** a user sets 2 of P9001 and 3 of P9001 in the same request
- **THEN** the order has one line of P9001 with quantity 5

#### Scenario: Price in the request

- **WHEN** a user sets 1 of P9001 and sends a unit price of 1 cent for that line
- **THEN** the line's unit price is the table price 28990

#### Scenario: Too many lines

- **WHEN** a user sets 51 different active products
- **THEN** the system responds 422 with code `LIMITE_DE_ITENS` and the order's items do not change

#### Scenario: Repeated products within the line limit

- **WHEN** a user sends 51 lines that name 50 different active products
- **THEN** the system responds 200 with 50 lines

#### Scenario: Invalid quantity

- **WHEN** a user sets a quantity of 0, of 1.5, or of 10000 for P9001
- **THEN** the system responds 422 with code `QUANTIDADE_INVALIDA` and the `produtoId` of P9001, and the order's items do not change

#### Scenario: Invalid line hidden by the sum

- **WHEN** a user sets 0 of P9001 and 3 of P9001 in the same request
- **THEN** the system responds 422 with code `QUANTIDADE_INVALIDA` and the `produtoId` of P9001, although the sum is 3

#### Scenario: Summed quantity above the maximum

- **WHEN** a user sets 5000 of P9001 and 5000 of P9001 in the same request
- **THEN** the system responds 422 with code `QUANTIDADE_INVALIDA`, because the summed quantity is 10000

#### Scenario: Inactive product

- **WHEN** a user sets a line with an inactive product
- **THEN** the system responds 422 with code `PRODUTO_INATIVO` and that `produtoId`, and the order's items do not change

#### Scenario: Unknown product

- **WHEN** a user sets a line with a well-formed product id that matches no product
- **THEN** the system responds 422 with code `PRODUTO_NAO_ENCONTRADO` and that `produtoId`, and the order's items do not change

#### Scenario: Total above the database limit

- **WHEN** a user sets 50 lines, each with 9999 units of a different active product priced 4750 cents
- **THEN** the system responds 422 with code `VALOR_ACIMA_DO_PERMITIDO` and no `produtoId`, because the total would be 2374762500 cents, and the order's items do not change

#### Scenario: Malformed body

- **WHEN** a user sends items without a list, a line without `produtoId`, a `produtoId` that is not a UUID, or a quantity that is not a number
- **THEN** the system responds 400

#### Scenario: Two changes at the same time

- **WHEN** two requests set different item lists on the same order at the same time
- **THEN** the order ends with the complete list of one of the two requests, never a mix of both

### Requirement: Order status when items change

The system SHALL accept item changes only for orders in `RASCUNHO` or `BLOQUEADO_POR_CREDITO`; any other status MUST answer `409` with code `STATUS_NAO_EDITAVEL` and change nothing, even when the items would also break a rule. When the items of a `BLOQUEADO_POR_CREDITO` order change, the order SHALL go back to `RASCUNHO` and the system SHALL record a status history entry from `BLOQUEADO_POR_CREDITO` to `RASCUNHO` by the user. An order whose client stopped being `ATIVO` after the draft was opened SHALL still accept item changes.

#### Scenario: Order already being sent or sent

- **WHEN** a user sets the items of an order in `ENVIANDO`, `ENVIADO_AO_ERP`, `ERRO_DE_ENVIO`, `AGUARDANDO_FINANCEIRO`, `APROVADO`, or `RECUSADO`
- **THEN** the system responds 409 with code `STATUS_NAO_EDITAVEL` and the order does not change

#### Scenario: Order blocked by credit is edited

- **WHEN** Patrícia sets the items of her order in `BLOQUEADO_POR_CREDITO`
- **THEN** the system responds 200, the order is in `RASCUNHO`, and its history starts with an entry from `BLOQUEADO_POR_CREDITO` to `RASCUNHO` by Patrícia

#### Scenario: Draft stays a draft

- **WHEN** a user sets the items of an order in `RASCUNHO`
- **THEN** the order stays in `RASCUNHO` and no history entry is added

#### Scenario: Client blocked after the draft

- **WHEN** a user sets the items of a `RASCUNHO` order whose client became `BLOQUEADO` after the draft was opened
- **THEN** the system responds 200 with the new items

### Requirement: Codes of the order rule errors

Every `409` and `422` answer of the order routes SHALL be a Problem Details body with an English `title` and `detail`, a `type` URI of the rule, and a `codigo` field with one of `CLIENTE_BLOQUEADO`, `CLIENTE_INATIVO`, `QUANTIDADE_INVALIDA`, `LIMITE_DE_ITENS`, `PRODUTO_INATIVO`, `PRODUTO_NAO_ENCONTRADO`, `VALOR_ACIMA_DO_PERMITIDO`, or `STATUS_NAO_EDITAVEL`. Errors about one line (`QUANTIDADE_INVALIDA`, `PRODUTO_INATIVO`, `PRODUTO_NAO_ENCONTRADO`, and `VALOR_ACIMA_DO_PERMITIDO` for a line's subtotal) SHALL also carry that line's `produtoId`. The code MUST stay the same when the `detail` text changes.

#### Scenario: Rule error body

- **WHEN** a user sets a line with an inactive product
- **THEN** the body has `status` 422, `codigo` `PRODUTO_INATIVO`, the product's `produtoId`, a `type` URI, and an English `detail`

#### Scenario: Status error body

- **WHEN** a user sets the items of an order in `ENVIADO_AO_ERP`
- **THEN** the body has `status` 409, `codigo` `STATUS_NAO_EDITAVEL`, and no `produtoId`

### Requirement: Reading an order

The system SHALL return an order with its id, number, status, client (id, ERP code, company name, status), portfolio salesperson (the client's salesperson code and the name of the active salesperson user with that code, or no name), creator (id and name), items in the order each product first appeared in the request that set them, with repeated products summed into the first line (product id, ERP code, description, unit, quantity, unit price, subtotal), total, ERP number (none until it is sent), the client's credit position (limit, open, overdue, and available amounts in cents, RN-01), the available credit after the order (available amount minus the order total, which may be negative), the status history newest first (from, to, user id and name, reason, time), and its creation and update times. A malformed order id MUST answer `400`, and an order that does not exist MUST answer `404`.

#### Scenario: History newest first

- **WHEN** a user reads an order that was opened, then blocked by credit, then had its items changed
- **THEN** the history lists the entry from `BLOQUEADO_POR_CREDITO` to `RASCUNHO` first and the entry from no status to `RASCUNHO` last

#### Scenario: Items keep the order the user entered

- **WHEN** a user sets 10 of P9002, 2 of P9001, and 1 of P9002, and reopens the order
- **THEN** the items come back as P9002 with quantity 11 and then P9001 with quantity 2

#### Scenario: Credit after the order

- **WHEN** a user reads an order with total 105480 whose client has 500000 of available credit
- **THEN** the credit position shows 500000 available, and the credit after the order is 394520

#### Scenario: Order above the available credit

- **WHEN** a user reads an order with total 105480 whose client has 100000 of available credit
- **THEN** the credit after the order is -5480

#### Scenario: Portfolio salesperson without a portal user

- **WHEN** a user reads an order whose client's salesperson code has no active salesperson user
- **THEN** the salesperson shows the code and no name

#### Scenario: Unknown or malformed order id

- **WHEN** a user reads an order id that does not exist, or one that is not a UUID
- **THEN** the system responds 404 for the id that does not exist and 400 for the malformed one
