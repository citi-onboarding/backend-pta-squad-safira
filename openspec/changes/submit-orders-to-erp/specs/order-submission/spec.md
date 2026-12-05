## Purpose

Defines the public contract for submitting a portal order to the ERP and reporting submission outcomes to the frontend.

## ADDED Requirements

### Requirement: Authorized order submission

The system SHALL accept POST /pedidos/{id}/enviar from VENDEDOR for orders in their portfolio and from GERENTE. The JSON body SHALL be required and SHALL carry a required totalConfirmadoCentavos in nonnegative integer cents.

#### Scenario: Missing body or confirmed total

- **WHEN** the request has no body, or a body without totalConfirmadoCentavos
- **THEN** the API responds 400

#### Scenario: Successful send or reconciliation

- **WHEN** an authorized user submits an order and the ERP accepts it or reconciliation finds it
- **THEN** the API responds 200 with OrderSubmitted: the full order with status ENVIADO_AO_ERP and a required numeroErp

#### Scenario: Repeated request for an already-sent order

- **WHEN** an authorized user requests submission of an order already in ENVIADO_AO_ERP
- **THEN** the API responds 200 with OrderSubmitted and its existing numeroErp
- **AND** the order is not sent to the ERP again
- **AND** the price check does not run

#### Scenario: Missing session

- **WHEN** the user does not have a valid session
- **THEN** the API responds 401

#### Scenario: Forbidden role

- **WHEN** FINANCEIRO or ADMINISTRADOR requests submission
- **THEN** the API responds 403

#### Scenario: Outside the portfolio

- **WHEN** VENDEDOR requests an order outside their portfolio
- **THEN** the API responds 404 as for an absent order

#### Scenario: Missing order

- **WHEN** an authorized user requests an order that does not exist
- **THEN** the API responds with the same 404 as an order outside the user's portfolio (RN-08)

### Requirement: Stable submission failures

The API MUST return domain failures as application/problem+json with an English detail and stable codigo.

#### Scenario: Statuses that acquire the lock

- **WHEN** the order is in RASCUNHO, BLOQUEADO_POR_CREDITO, or ERRO_DE_ENVIO
- **THEN** the submission acquires the lock and continues

#### Scenario: Another submission is running

- **WHEN** another submission owns the lock in ENVIANDO, last updated three minutes ago or less
- **THEN** the API responds 409 JA_EM_ENVIO with statusPedido ENVIANDO and numeric status 409

#### Scenario: Stale submission is taken over

- **WHEN** the order is in ENVIANDO and was last updated more than three minutes ago
- **THEN** a new submission acquires the lock, reconciles the order with the ERP first, as a retry from ERRO_DE_ENVIO does, and goes on with the submission
- **AND** the request that held the old lock does not call the ERP create again

#### Scenario: Status that does not allow a submission

- **WHEN** the order is in AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO
- **THEN** the API responds 409 ENVIO_NAO_PERMITIDO with statusPedido set to that status and numeric status 409

#### Scenario: Order without items

- **WHEN** an order in RASCUNHO, BLOQUEADO_POR_CREDITO, or ERRO_DE_ENVIO has no items
- **THEN** the API responds 422 PEDIDO_SEM_ITENS with no extra fields, checked after the status is resolved and before the lock is acquired
- **AND** the order stays in its status

#### Scenario: Order without items in a status that does not acquire the lock

- **WHEN** an order without items is in ENVIANDO, ENVIADO_AO_ERP, AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO
- **THEN** the API answers as for that status (409 JA_EM_ENVIO, 200, or 409 ENVIO_NAO_PERMITIDO), not PEDIDO_SEM_ITENS

#### Scenario: Insufficient credit

- **WHEN** the credit check finds insufficient credit
- **THEN** the API responds 422 CREDITO_INSUFICIENTE with credito, totalCentavos, and excedenteCentavos

#### Scenario: Inactive or missing ERP customer

- **WHEN** the customer is blocked, inactive, or missing from the ERP
- **THEN** the API responds 422 CLIENTE_NAO_ATIVO with statusCliente set to BLOQUEADO, INATIVO, or NAO_ENCONTRADO, respectively

#### Scenario: Credit unavailable

- **WHEN** the ERP is unavailable and credit cannot be verified
- **THEN** the API responds 503 CREDITO_NAO_CONFERIDO

#### Scenario: Prices unavailable

- **WHEN** the ERP fails while the current prices are read
- **THEN** the API responds 503 PRECOS_NAO_CONFERIDOS with no extra fields
- **AND** the order goes back to its previous status, except after an inconclusive reconciliation (see "Inconclusive reconciliation keeps the order locked")

#### Scenario: Product unavailable

- **WHEN** a product of the order is missing or inactive in the ERP when the prices are read
- **THEN** the API responds 422 PRODUTO_INDISPONIVEL with produtos listing produto and descricao of each one
- **AND** the order goes back to its previous status, except an order coming from ERRO_DE_ENVIO whose reconciliation read every ERP order page without finding it, which goes to RASCUNHO with a new chaveEnvio, and an order whose reconciliation was inconclusive

#### Scenario: Product unavailable after an inconclusive reconciliation

- **WHEN** an order coming from ERRO_DE_ENVIO, or a stale ENVIANDO whatever status its sending entry came from, has a product missing or inactive in the ERP and reconciliation stopped at its page limit before the last ERP order page
- **THEN** the API responds 422 PRODUTO_INDISPONIVEL with produtos
- **AND** the order goes back to ERRO_DE_ENVIO with the original chaveEnvio and locked items, and the history entry states that the product is unavailable and the previous send could not be confirmed in the ERP

#### Scenario: Prices changed

- **WHEN** the total computed with the current ERP prices differs from totalConfirmadoCentavos
- **THEN** the server saves the new prices and does not send the order
- **AND** the API responds 409 PRECOS_MUDARAM with itens containing produto, antesCentavos, and agoraCentavos, plus totalAnteriorCentavos and novoTotalCentavos

#### Scenario: Reconciliation skips the price check

- **WHEN** reconciliation finds the order in the ERP with the same items and quantities as the portal order
- **THEN** the API responds 200 without checking prices

#### Scenario: Stale confirmation without individual price changes

- **WHEN** none of the individual ERP prices changed and totalConfirmadoCentavos differs from the current order total
- **THEN** the API responds 409 PRECOS_MUDARAM with an empty itens list and novoTotalCentavos set to the amount to confirm

#### Scenario: ERP rejection

- **WHEN** the ERP rejects the order
- **THEN** the API responds 422 ERP_RECUSOU with a Portuguese motivo whose first character is not uppercase and whose last character is neither a period nor whitespace
- **AND** the order goes to RASCUNHO with a new chaveEnvio, except in the case of "ERP rejection that may follow an earlier send"

#### Scenario: ERP rejection that may follow an earlier send

- **WHEN** the ERP rejects the order with 422 after an inconclusive reconciliation, or after a retried create attempt in the same request
- **THEN** the API responds 422 ERP_RECUSOU with motivo
- **AND** the order goes back to ERRO_DE_ENVIO with the original chaveEnvio and locked items, because the ERP may already hold the order under that key and refuse the repeat (ADR-0007), and the history entry states that the ERP refused the order and the previous send could not be confirmed in the ERP

#### Scenario: Uncertain send outcome

- **WHEN** no response arrives after the attempts the deadline allows (at most three), the deadline expires after the ERP create call, or a failure occurs after ERP order creation
- **THEN** the API responds 502 ERRO_DE_ENVIO

#### Scenario: Failure after the ERP number was saved

- **WHEN** the ERP accepted the order, the portal saved ENVIADO_AO_ERP with the numeroErp, and a failure occurs before the response is sent
- **THEN** the API responds 502 ERRO_DE_ENVIO
- **AND** the order stays in ENVIADO_AO_ERP with its numeroErp, which the client reads with GET /pedidos/{id}, and a new submission answers 200 with the same order

#### Scenario: Deadline exhausted while reading prices

- **WHEN** the submission deadline is exhausted while the current ERP prices are read
- **THEN** the API responds 503 PRECOS_NAO_CONFERIDOS and the order goes back to its previous status, except after an inconclusive reconciliation (see "Inconclusive reconciliation keeps the order locked")

#### Scenario: History counts the real attempts

- **WHEN** the ERP create gets no confirmation and the order goes to ERRO_DE_ENVIO
- **THEN** the history entry states the number of create attempts actually made, never more than were made
- **AND** a Retry-After wait that would pass the deadline ends the attempts, so the entry may state a single attempt

#### Scenario: Internal failure before the ERP create call

- **WHEN** a failure that is not an ERP read, credit, or deadline failure (for example, a database failure or a missing ERP submission configuration) occurs before the ERP create call
- **THEN** the order goes back to its previous status, except after an inconclusive reconciliation (see "Inconclusive reconciliation keeps the order locked")
- **AND** the API responds 500 without internal details, never 503 CREDITO_NAO_CONFERIDO or PRECOS_NAO_CONFERIDOS

#### Scenario: Deadline exhausted before the ERP create call

- **WHEN** the submission deadline is exhausted before the first ERP create attempt (during reconciliation, the credit check, or while the lock is confirmed for the create)
- **THEN** the API responds 503 CREDITO_NAO_CONFERIDO and the order goes back to its previous status, except after an inconclusive reconciliation (see "Inconclusive reconciliation keeps the order locked")

### Requirement: Rotate the key when a reconciled retry becomes editable

A retry from ERRO_DE_ENVIO or a stale ENVIANDO MUST get a fresh submission key when reconciliation completes without finding an ERP order and the order becomes editable again.

#### Scenario: Retried order is blocked by credit after reconciliation

- **WHEN** reconciliation reads every ERP order page without finding the order and the live credit check blocks a retry from ERRO_DE_ENVIO
- **THEN** the portal records one transition to BLOQUEADO_POR_CREDITO and saves a fresh submission key
- **AND** no ERP create is attempted

#### Scenario: Complete scan without a match rotates the key

- **WHEN** reconciliation reads every ERP order page without finding the order and the order becomes editable again
- **THEN** the portal saves a fresh submission key

#### Scenario: Inconclusive scan keeps the key

- **WHEN** reconciliation stops at its page limit before the last ERP order page without finding the order
- **THEN** the portal keeps the original submission key and the items stay locked
- **AND** when the live credit check blocks the order, the API responds 422 CREDITO_INSUFICIENTE, the order goes back to ERRO_DE_ENVIO instead of BLOQUEADO_POR_CREDITO, and the history entry states that the previous send could not be confirmed in the ERP
- **AND** no ERP create is attempted, and PUT /pedidos/{id}/itens responds 409 STATUS_NAO_EDITAVEL

### Requirement: Inconclusive reconciliation keeps the order locked

After an inconclusive reconciliation the ERP may already hold the order under the original submission key. Every outcome before the ERP create call MUST therefore move the order to ERRO_DE_ENVIO with the original chaveEnvio and locked items, whatever status the sending entry in the history came from (RASCUNHO, BLOQUEADO_POR_CREDITO, or ERRO_DE_ENVIO). The HTTP answer of each outcome stays the same, and the history entry states the outcome and that the previous send could not be confirmed in the ERP.

A reconciliation scan that does not finish is also inconclusive. When a submission reconciles, it MUST be treated as inconclusive from the start, and only a scan that ends as found or absent MAY stop being inconclusive. A failure during the scan (ERP unavailable, deadline, invalid ERP answer, or an internal error) therefore keeps the order locked like any other inconclusive scan (follow-up on PR #40, 2026-12-04).

#### Scenario: Stale send from an editable status after an inconclusive scan

- **WHEN** a stale ENVIANDO whose sending entry came from RASCUNHO or BLOQUEADO_POR_CREDITO is taken over and reconciliation stops at its page limit before the last ERP order page without finding the order
- **THEN** an outcome before the ERP create call never restores the editable status and never writes BLOQUEADO_POR_CREDITO
- **AND** PUT /pedidos/{id}/itens responds 409 STATUS_NAO_EDITAVEL afterwards

#### Scenario: Scan interrupted by an ERP failure

- **WHEN** a stale ENVIANDO whose sending entry came from RASCUNHO or BLOQUEADO_POR_CREDITO is taken over and an ERP order page read fails mid-scan because of the ERP, the deadline, or an invalid ERP answer
- **THEN** the API responds 503 CREDITO_NAO_CONFERIDO and no ERP create is attempted
- **AND** the order goes to ERRO_DE_ENVIO with the original chaveEnvio and locked items, with the history reason "Não foi possível conferir o ERP; o envio anterior não pôde ser confirmado no ERP."

#### Scenario: Scan interrupted by an internal failure

- **WHEN** a stale ENVIANDO whose sending entry came from RASCUNHO or BLOQUEADO_POR_CREDITO is taken over and an internal failure interrupts the reconciliation scan
- **THEN** the API responds 500 without internal details and no ERP create is attempted
- **AND** the order goes to ERRO_DE_ENVIO with the original chaveEnvio and locked items, with the history reason "Falha interna antes do envio ao ERP; o envio anterior não pôde ser confirmado no ERP."

#### Scenario: Inactive customer after an inconclusive scan

- **WHEN** the customer is blocked, inactive, or missing from the ERP after an inconclusive reconciliation
- **THEN** the API responds 422 CLIENTE_NAO_ATIVO as usual
- **AND** the order goes to ERRO_DE_ENVIO with the original chaveEnvio and locked items, with the history reason "Cliente não ativo no ERP; o envio anterior não pôde ser confirmado no ERP."

#### Scenario: Insufficient credit after an inconclusive scan

- **WHEN** the live credit check blocks the order after an inconclusive reconciliation
- **THEN** the API responds 422 CREDITO_INSUFICIENTE as usual
- **AND** the order goes to ERRO_DE_ENVIO with the original chaveEnvio and locked items, with the history reason "Total acima do limite disponível; o envio anterior não pôde ser confirmado no ERP."

#### Scenario: Prices changed after an inconclusive scan

- **WHEN** the total with the current ERP prices differs from totalConfirmadoCentavos after an inconclusive reconciliation
- **THEN** the server saves the new prices and the API responds 409 PRECOS_MUDARAM as usual
- **AND** the order goes to ERRO_DE_ENVIO with the original chaveEnvio and locked items, with the history reason "Preços mudaram no ERP; o envio anterior não pôde ser confirmado no ERP."
- **AND** a new submission with the new total is accepted from ERRO_DE_ENVIO and sends with the original chaveEnvio

#### Scenario: Product unavailable after an inconclusive scan

- **WHEN** a product is missing or inactive in the ERP after an inconclusive reconciliation
- **THEN** the API responds 422 PRODUTO_INDISPONIVEL as usual
- **AND** the order goes to ERRO_DE_ENVIO with the original chaveEnvio and locked items, with the history reason "Produto indisponível no ERP; o envio anterior não pôde ser confirmado no ERP."

#### Scenario: ERP unavailable after an inconclusive scan

- **WHEN** the credit check or the price read fails because of the ERP or the deadline after an inconclusive reconciliation
- **THEN** the API responds 503 CREDITO_NAO_CONFERIDO or 503 PRECOS_NAO_CONFERIDOS as usual
- **AND** the order goes to ERRO_DE_ENVIO with the original chaveEnvio and locked items, with the history reason "Não foi possível conferir o ERP; o envio anterior não pôde ser confirmado no ERP."

#### Scenario: Internal failure after an inconclusive scan

- **WHEN** an internal failure occurs before the ERP create call after an inconclusive reconciliation
- **THEN** the API responds 500 without internal details as usual
- **AND** the order goes to ERRO_DE_ENVIO with the original chaveEnvio and locked items, with the history reason "Falha interna antes do envio ao ERP; o envio anterior não pôde ser confirmado no ERP."

### Requirement: ERP order matches the portal items

An ERP order returned by the create call or found by reconciliation MUST have exactly the portal order items: the same products, in the same quantities, and no other product. Otherwise the submission MUST NOT be accepted as a success.

#### Scenario: ERP order with a different quantity

- **WHEN** the ERP order returned by the create call or found by reconciliation has a portal product in a different quantity
- **THEN** the API responds 502 ERRO_DE_ENVIO and no ERP number is saved
- **AND** the order stays in ERRO_DE_ENVIO with the original submission key, and the history entry states that the ERP order has a different quantity

#### Scenario: ERP order with an extra item

- **WHEN** the ERP order returned by the create call or found by reconciliation has a product that is not in the portal order
- **THEN** the API responds 502 ERRO_DE_ENVIO and no ERP number is saved
- **AND** the order stays in ERRO_DE_ENVIO with the original submission key, and the history entry states that the ERP order has an item that is not in the portal

### Requirement: Submission payload stays stable

PUT /pedidos/{id}/itens MUST preserve the payload associated with the submission key.

#### Scenario: Editing an order during sending or after a send error

- **WHEN** an authorized user attempts to replace items in ENVIANDO or ERRO_DE_ENVIO
- **THEN** the API responds 409 STATUS_NAO_EDITAVEL without changing the items
