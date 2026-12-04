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

- **WHEN** another submission owns the lock in ENVIANDO
- **THEN** the API responds 409 JA_EM_ENVIO with statusPedido ENVIANDO and numeric status 409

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
- **AND** the order goes back to its previous status

#### Scenario: Product unavailable

- **WHEN** a product of the order is missing or inactive in the ERP when the prices are read
- **THEN** the API responds 422 PRODUTO_INDISPONIVEL with produtos listing produto and descricao of each one
- **AND** the order goes back to its previous status, except an order coming from ERRO_DE_ENVIO, which goes to RASCUNHO with a new chaveEnvio

#### Scenario: Prices changed

- **WHEN** the total computed with the current ERP prices differs from totalConfirmadoCentavos
- **THEN** the server saves the new prices and does not send the order
- **AND** the API responds 409 PRECOS_MUDARAM with itens containing produto, antesCentavos, and agoraCentavos, plus totalAnteriorCentavos and novoTotalCentavos

#### Scenario: Reconciliation skips the price check

- **WHEN** reconciliation finds the order in the ERP
- **THEN** the API responds 200 without checking prices

#### Scenario: Stale confirmation without individual price changes

- **WHEN** none of the individual ERP prices changed and totalConfirmadoCentavos differs from the current order total
- **THEN** the API responds 409 PRECOS_MUDARAM with an empty itens list and novoTotalCentavos set to the amount to confirm

#### Scenario: ERP rejection

- **WHEN** the ERP rejects the order
- **THEN** the API responds 422 ERP_RECUSOU with a Portuguese motivo whose first character is not uppercase and whose last character is neither a period nor whitespace

#### Scenario: Uncertain send outcome

- **WHEN** no response arrives after three attempts, the deadline expires after the ERP create call, or a failure occurs after ERP order creation
- **THEN** the API responds 502 ERRO_DE_ENVIO

#### Scenario: Deadline exhausted before the ERP create call

- **WHEN** the submission deadline is exhausted during reconciliation or the credit check, before the ERP create call
- **THEN** the API responds 503 CREDITO_NAO_CONFERIDO and the order goes back to its previous status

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

### Requirement: Submission payload stays stable

PUT /pedidos/{id}/itens MUST preserve the payload associated with the submission key.

#### Scenario: Editing an order during sending or after a send error

- **WHEN** an authorized user attempts to replace items in ENVIANDO or ERRO_DE_ENVIO
- **THEN** the API responds 409 STATUS_NAO_EDITAVEL without changing the items
