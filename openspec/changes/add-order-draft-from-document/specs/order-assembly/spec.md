## MODIFIED Requirements

### Requirement: Opening an order draft

`POST /pedidos` SHALL accept a required UUID `clienteId` and optional UUID `documentoId`. A newly created draft SHALL answer `201` with status `RASCUNHO`, no items, a total of 0, the next order number, the signed-in user as its creator, and one status history entry from no status to `RASCUNHO` by that user.

The system SHALL first return `404` for a missing client or a client outside the user's portfolio, then `422 CLIENTE_BLOQUEADO` or `422 CLIENTE_INATIVO` for a client that is not `ATIVO`. Without `documentoId`, the system SHALL return an existing `RASCUNHO` or `BLOQUEADO_POR_CREDITO` order for the same client and user with `200`, or create a draft if none is reusable. Concurrent manual requests for the same client and user with no reusable draft SHALL create a single draft.

With `documentoId`, the system SHALL verify the document in this order:

1. Return `422 DOCUMENTO_NAO_ENCONTRADO` if it is missing or inaccessible. The uploader and a `GERENTE` have document access.
2. Return `409 DOCUMENTO_JA_CONFIRMADO` if it is already `CONFIRMADO`.
3. Return `422 DOCUMENTO_INVALIDO` if it is not a `PEDIDO` in `AGUARDANDO_CONFIRMACAO`.
4. Return `422 DOCUMENTO_DE_OUTRO_CLIENTE` if it belongs to a different customer.

For an eligible document the system SHALL always create a new draft and save `Pedido.documentoId`, record `Criado pela triagem do documento {arquivo}` in the initial history entry, and change the document to `CONFIRMADO` with `confirmadoPorId` and `confirmadoEm`. These effects SHALL succeed or fail together. For concurrent attempts to confirm the same document, at most one draft SHALL be created and each losing confirmation SHALL return `409 DOCUMENTO_JA_CONFIRMADO`. An expired contract SHALL allow confirmation of an otherwise eligible draft. Items SHALL be set separately through the existing `PUT /pedidos/:id/itens` workflow, at ERP table prices.

#### Scenario: New empty manual draft

- **WHEN** a salesperson opens a draft for an active client in their portfolio with no `documentoId` and no draft to reuse
- **THEN** the system responds 201 with an order in `RASCUNHO`, no items, total 0, that salesperson as creator, and one history entry from no status to `RASCUNHO` by the salesperson

#### Scenario: Existing manual draft is reused

- **WHEN** a salesperson opens a draft without `documentoId` and already has a `RASCUNHO` order for the client
- **THEN** the system responds 200 with that order and creates no order

#### Scenario: Another user's draft is not reused

- **WHEN** a sales manager opens a draft without `documentoId` and only another user has a `RASCUNHO` order for the client
- **THEN** the system responds 201 with a new draft created by the sales manager

#### Scenario: Order blocked by credit is reused

- **WHEN** a salesperson opens a draft without `documentoId` and their only order for the client is `BLOQUEADO_POR_CREDITO`
- **THEN** the system responds 200 with that order, still `BLOQUEADO_POR_CREDITO`, and creates no order

#### Scenario: Blocked client

- **WHEN** a salesperson opens a draft for a `BLOQUEADO` client in their portfolio
- **THEN** the system responds 422 with `CLIENTE_BLOQUEADO`, creates no order, and leaves any referenced document unchanged

#### Scenario: Inactive client

- **WHEN** a user opens a draft for an `INATIVO` client in their portfolio
- **THEN** the system responds 422 with `CLIENTE_INATIVO`, creates no order, and leaves any referenced document unchanged

#### Scenario: Two manual requests at the same time

- **WHEN** a salesperson sends two manual requests at the same time to open a draft for a client with no reusable draft
- **THEN** exactly one draft is created for that client and salesperson, and both responses carry its ID

#### Scenario: Malformed ID or missing client ID

- **WHEN** a user opens a draft without `clienteId` or with a supplied `clienteId` or `documentoId` that is not a UUID
- **THEN** the system responds 400

#### Scenario: Document confirmation creates a new draft even when another is open

- **WHEN** an uploader opens a draft with a `PEDIDO` document in `AGUARDANDO_CONFIRMACAO` for the same active client in their portfolio and already has an open draft for that client
- **THEN** the system responds 201 with a new empty `RASCUNHO` and preserves the existing draft
- **AND** the new draft is linked to the document, its initial history has `Criado pela triagem do documento {arquivo}` with the original filename, and the document is committed as `CONFIRMADO` with the confirming user and timestamp

#### Scenario: Manager confirms another user's document

- **WHEN** a `GERENTE` opens a draft for an active client using another user's eligible purchase order document for that client
- **THEN** the system responds 201 and records the manager as the confirming user

#### Scenario: A second confirmation is rejected

- **WHEN** a user repeats the successful `POST /pedidos` request for the same `documentoId`
- **THEN** the system responds 409 with `DOCUMENTO_JA_CONFIRMADO` and creates no second linked draft

#### Scenario: Concurrent confirmation creates one linked draft

- **WHEN** two eligible requests concurrently confirm the same document
- **THEN** one receives 201 and the other receives 409 with `DOCUMENTO_JA_CONFIRMADO`
- **AND** only the winning draft and its initial history are committed, with the matching document confirmation

#### Scenario: Confirmation failure leaves no partial draft

- **WHEN** the document confirmation and linked draft cannot be committed as a single operation
- **THEN** the failed request leaves neither a new draft nor a document confirmation

#### Scenario: Salesperson outside the client portfolio is refused first

- **WHEN** a salesperson attempts to open a draft with `documentoId` for a client outside their portfolio
- **THEN** the system responds 404 before evaluating document eligibility and changes neither the orders nor the document

#### Scenario: Customer status is checked before the document

- **WHEN** the client is blocked or inactive and the supplied document is missing
- **THEN** the system responds with the applicable `CLIENTE_BLOQUEADO` or `CLIENTE_INATIVO` problem and creates no order

#### Scenario: Missing or inaccessible document

- **WHEN** an otherwise eligible requester references a nonexistent document or, as a salesperson, a document uploaded by another user
- **THEN** both cases respond with `422 DOCUMENTO_NAO_ENCONTRADO` and create no order

#### Scenario: Document type or state is invalid

- **WHEN** an otherwise eligible requester references an accessible document that is not confirmed and either is not `PEDIDO` or is not `AGUARDANDO_CONFIRMACAO`
- **THEN** the system responds `422 DOCUMENTO_INVALIDO` and changes neither the orders nor the document

#### Scenario: Document belongs to a different customer

- **WHEN** an otherwise eligible requester references an accessible pending purchase order associated with a different customer
- **THEN** the system responds `422 DOCUMENTO_DE_OUTRO_CLIENTE` and changes neither the orders nor the document

#### Scenario: Customer has an expired contract

- **WHEN** an eligible user confirms a pending purchase order for its active customer whose latest contract has expired
- **THEN** the system responds 201 with the linked draft and marks the document `CONFIRMADO`

#### Scenario: Items are added after confirmation

- **WHEN** a salesperson confirms the document and then submits reviewed items to `PUT /pedidos/:id/itens`
- **THEN** the existing item rules apply and the saved unit prices come from the ERP product table
