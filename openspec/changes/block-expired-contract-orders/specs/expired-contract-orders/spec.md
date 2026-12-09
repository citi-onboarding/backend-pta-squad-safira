## Purpose

Let salespeople prepare orders and identify when the customer's contract prevents submission to the ERP.

## ADDED Requirements

### Requirement: Customer-level expiry date

The system SHALL use today's calendar date in America/Recife. It SHALL return the latest contract end date only if the customer has contracts, none covers today (start and end inclusive), and the latest end precedes today. Otherwise it SHALL return null. GET /pedidos/{id} SHALL include this result as the required nullable date `cliente.contratoVencidoEm` for an authorized reader.

#### Scenario: Latest term ended yesterday

- **WHEN** an order is read after all of the customer's terms ended
- **THEN** the order customer contains the most recent end date in YYYY-MM-DD format

#### Scenario: Active, absent or renewed contract

- **WHEN** a customer has no contracts, has a term covering today, or has an expired term and a registered renewal starting in the future
- **THEN** the order customer contains null

#### Scenario: Automatic renewal does not extend the term

- **WHEN** the customer's only contract has automatic renewal and its `fim` precedes today, and no new contract is registered
- **THEN** the result is that `fim`, because automatic renewal counts only once the Commercial team registers the renewed contract

#### Scenario: Recife date at the UTC boundary

- **WHEN** it is 01:00 UTC on December 10 and a contract ends on December 9
- **THEN** that contract remains in force on December 9 in Recife and the result is null

### Requirement: Refuse submission until renewal

POST /pedidos/{id}/enviar SHALL check expiry after active customer validation and before credit validation. The expiry check SHALL run before any credit computation, so a refused order is never moved to BLOQUEADO_POR_CREDITO. On refusal it SHALL return 422 Problem Details with type `https://distrilux.dev/problems/order-contract-expired`, `codigo: CONTRATO_VENCIDO`, non-null `contratoVencidoEm` and English detail explaining that renewal permits submission. The refusal SHALL issue no order creation request to the ERP and record only the status transitions for the submission attempt.

#### Scenario: Expiry blocks an otherwise eligible submission

- **WHEN** a salesperson submits a nonempty order from RASCUNHO or BLOQUEADO_POR_CREDITO for an active customer with an expiry date
- **THEN** the API returns the documented 422 with that date, even with insufficient credit, and restores the prior status without creating an ERP order. History records only the transition from the prior status to ENVIANDO and the return from ENVIANDO to that status

#### Scenario: Expiry takes precedence over insufficient credit

- **WHEN** a salesperson submits an order from RASCUNHO whose customer has an expiry date and whose total exceeds the available credit
- **THEN** the API returns CONTRATO_VENCIDO, not CREDITO_INSUFICIENTE, and the order returns to RASCUNHO. No BLOQUEADO_POR_CREDITO transition is recorded

#### Scenario: Inactive customer takes precedence

- **WHEN** a submission reaches customer validation and the expired customer is inactive
- **THEN** the existing CLIENTE_NAO_ATIVO response takes precedence

#### Scenario: Inconclusive reconciliation

- **WHEN** reconciliation is inconclusive and the subsequent contract check refuses submission
- **THEN** the response carries CONTRATO_VENCIDO and the order remains in ERRO_DE_ENVIO with its original key and locked items, without creating an ERP order. The transition from ENVIANDO to ERRO_DE_ENVIO records the reason "Contrato vencido; o envio anterior não pôde ser confirmado no ERP."

#### Scenario: Order from ERRO_DE_ENVIO not found by reconciliation

- **WHEN** a salesperson submits an order from ERRO_DE_ENVIO, reconciliation reads every ERP page without finding it, and the contract check refuses submission
- **THEN** the response carries CONTRATO_VENCIDO and the order goes to RASCUNHO with a new `chaveEnvio` and editable items, as PRODUTO_INDISPONIVEL does, without creating an ERP order. History records ERRO_DE_ENVIO to ENVIANDO and ENVIANDO to RASCUNHO

#### Scenario: Draft editing and renewal

- **WHEN** a salesperson creates or edits a draft for an expired customer
- **THEN** expiry alone does not prevent saving the draft

#### Scenario: Submit the same order after renewal

- **WHEN** a renewal is registered, including one with a future start date, and the same order is resubmitted
- **THEN** the contract check permits submission and the usual credit and ERP checks apply

#### Scenario: Already submitted order

- **WHEN** an authorized retry resolves to an already submitted ERP order after the customer's contract expires
- **THEN** the existing successful replay returns without a new ERP submission
