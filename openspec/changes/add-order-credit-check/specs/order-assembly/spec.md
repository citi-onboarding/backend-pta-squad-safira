## MODIFIED Requirements

### Requirement: Reading an order

The system SHALL return an order with its id, number, status, client (id, ERP code, company name, status), portfolio salesperson (the client's salesperson code and the name of the active salesperson user with that code, or no name), creator (id and name), items in the order each product first appeared in the request that set them, with repeated products summed into the first line (product id, ERP code, description, unit, quantity, unit price, subtotal), total, ERP number (none until it is sent), the client's credit position (limit, open, overdue, unbilled orders, and available amounts in cents, RN-01, with the unbilled orders deducted as in the client profile, except that an order in `AGUARDANDO_FINANCEIRO` is ignored in its own unbilled orders sum so its screen deducts its own total once in the credit after the order), the available credit after the order, the status history newest first (from, to, user id and name, reason, time), and its creation and update times. The available credit after the order SHALL be the available amount minus the order total, which may be negative, while the order is `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, or `AGUARDANDO_FINANCEIRO` (the same order above the limit, waiting for finance). In `ENVIANDO`, `ENVIADO_AO_ERP`, and `APROVADO` it SHALL be the available amount itself, because the order is already deducted as an unbilled order or, once invoiced, as receivables, and MUST NOT be deducted twice. In `ERRO_DE_ENVIO` and `RECUSADO` it SHALL also be the available amount itself, although the order is deducted nowhere: `ERRO_DE_ENVIO` is a known risk decided by the PM (an order resent later uses credit that the screen did not show), and a `RECUSADO` order is not sent. A malformed order id MUST answer `400`, and an order that does not exist MUST answer `404`.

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

#### Scenario: Order waiting for finance

- **WHEN** a user reads an order of 300000 in `AGUARDANDO_FINANCEIRO` whose client has 500000 of available credit before that order
- **THEN** the credit position does not include that order in unbilled orders (500000 available), and the credit after the order is 200000, deducting it once

#### Scenario: Order approved by finance

- **WHEN** a user reads an order of 300000 in `APROVADO` whose client has a credit limit of 1000000 and nothing else
- **THEN** the credit position shows 300000 of unbilled orders and 700000 available, and the credit after the order is also 700000, not 400000

#### Scenario: Order with a sending error

- **WHEN** a user reads an order of 300000 in `ERRO_DE_ENVIO` whose client has 500000 of available credit
- **THEN** the credit after the order is 500000, and the order is not part of the unbilled orders amount

#### Scenario: Sent order does not deduct its own total

- **WHEN** a user reads an order of 300000 in `ENVIADO_AO_ERP` that no receivable mentions, whose client has a credit limit of 1000000 and nothing else
- **THEN** the credit position shows 300000 of unbilled orders and 700000 available, and the credit after the order is also 700000, not 400000

#### Scenario: Portfolio salesperson without a portal user

- **WHEN** a user reads an order whose client's salesperson code has no active salesperson user
- **THEN** the salesperson shows the code and no name

#### Scenario: Unknown or malformed order id

- **WHEN** a user reads an order id that does not exist, or one that is not a UUID
- **THEN** the system responds 404 for the id that does not exist and 400 for the malformed one
