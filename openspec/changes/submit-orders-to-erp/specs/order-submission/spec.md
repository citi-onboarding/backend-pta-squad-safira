## Purpose

Defines the public contract for submitting a portal order to the ERP and reporting submission outcomes to the frontend.

## ADDED Requirements

### Requirement: Authorized order submission

The system SHALL accept POST /pedidos/{id}/enviar from VENDEDOR for orders in their portfolio and from GERENTE. The JSON body SHALL accept optional totalConfirmadoCentavos in nonnegative integer cents.

#### Scenario: Successful send or reconciliation

- **WHEN** an authorized user submits an order and the ERP accepts it or reconciliation finds it
- **THEN** the API responds 200 with the full Order representation used by GET /pedidos/{id}

#### Scenario: Repeated request for an already-sent order

- **WHEN** an authorized user requests submission of an order already in ENVIADO_AO_ERP
- **THEN** the API responds 200 with the full Order and its existing numeroErp
- **AND** the order is not sent to the ERP again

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

#### Scenario: Submission lock not acquired

- **WHEN** another submission owns the lock in ENVIANDO, or the current order status is AGUARDANDO_FINANCEIRO, APROVADO, or RECUSADO
- **THEN** the API responds 409 JA_EM_ENVIO with statusPedido set to the order's current status and numeric status 409

#### Scenario: Insufficient credit

- **WHEN** the credit check finds insufficient credit
- **THEN** the API responds 422 CREDITO_INSUFICIENTE with credito, totalCentavos, and excedenteCentavos

#### Scenario: Inactive or missing ERP customer

- **WHEN** the customer is blocked, inactive, or missing from the ERP
- **THEN** the API responds 422 CLIENTE_NAO_ATIVO with statusCliente set to BLOQUEADO, INATIVO, or NAO_ENCONTRADO, respectively

#### Scenario: Credit unavailable

- **WHEN** the ERP is unavailable and credit cannot be verified
- **THEN** the API responds 503 CREDITO_NAO_CONFERIDO

#### Scenario: Prices changed

- **WHEN** the order requires confirmation of updated prices
- **THEN** the API responds 409 PRECOS_MUDARAM with itens containing produto, antesCentavos, and agoraCentavos, plus totalAnteriorCentavos and novoTotalCentavos

#### Scenario: Stale confirmation without individual price changes

- **WHEN** none of the individual ERP prices changed and totalConfirmadoCentavos differs from the current order total
- **THEN** the API responds 409 PRECOS_MUDARAM with an empty itens list and novoTotalCentavos set to the amount to confirm

#### Scenario: ERP rejection

- **WHEN** the ERP rejects the order
- **THEN** the API responds 422 ERP_RECUSOU with a Portuguese motivo whose first character is not uppercase and whose last character is neither a period nor whitespace

#### Scenario: Uncertain send outcome

- **WHEN** no response arrives after three attempts, the deadline expires, or a failure occurs after ERP order creation
- **THEN** the API responds 502 ERRO_DE_ENVIO

### Requirement: Rotate the key when a reconciled retry becomes editable

A retry from ERRO_DE_ENVIO or a stale ENVIANDO MUST get a fresh submission key when reconciliation completes without finding an ERP order and the order becomes editable again.

#### Scenario: Retried order is blocked by credit after reconciliation

- **WHEN** reconciliation finds no ERP order and the live credit check blocks a retry from ERRO_DE_ENVIO
- **THEN** the portal records one transition to BLOQUEADO_POR_CREDITO and saves a fresh submission key
- **AND** no ERP create is attempted

### Requirement: Submission payload stays stable

PUT /pedidos/{id}/itens MUST preserve the payload associated with the submission key.

#### Scenario: Editing an order during sending or after a send error

- **WHEN** an authorized user attempts to replace items in ENVIANDO or ERRO_DE_ENVIO
- **THEN** the API responds 409 STATUS_NAO_EDITAVEL without changing the items
