## Purpose

Checks, right before an order is sent to the ERP, whether the client is still active and whether the order fits the available credit with the ERP data of that moment, so that no order goes above the credit limit (PRD 3.1, US-006).

## ADDED Requirements

### Requirement: Only an order being sent is checked

The credit check SHALL run only on an order in `ENVIANDO`: BACK-08 locks the order in that status and reconciles it with the ERP before it calls the check (PM decision of 2026-12-01). An order in any other status MUST make the check fail with an error of its own, without reading the ERP and without changing the order.

#### Scenario: Order being sent

- **WHEN** the check runs on an order in `ENVIANDO`
- **THEN** it reads the client and its receivables from the ERP and answers

#### Scenario: Order in another status

- **WHEN** the check runs on an order in `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, `ENVIADO_AO_ERP`, or `ERRO_DE_ENVIO`
- **THEN** the check fails with its not-being-sent error, the ERP is not called, and the order's status and history do not change

### Requirement: Credit check with the ERP data of the moment

The credit check of an order SHALL read the client's status, credit limit, and receivables from the ERP at the moment of the check, reading every page of the client's receivables, and SHALL NOT save them; the hourly sync saves ERP data. The unbilled orders SHALL come from the portal database (`ENVIADO_AO_ERP`, `ENVIANDO`, `AGUARDANDO_FINANCEIRO`, and `APROVADO`). The check SHALL finish reading the candidate orders and their saved ERP invoice numbers before requesting the first ERP receivables page. The available credit SHALL follow the rule of the client profile's credit position, with these differences: the open and overdue amounts come from the ERP receivables of the moment, an order counts as invoiced when its ERP number appears in any of those receivables, whatever their status, or in any saved ERP receivable, as in the client profile, and the order being checked MUST NOT count in the unbilled orders. A receivable is overdue when its due date is before today in the America/Recife time zone, whatever its ERP status. The check SHALL use the order total saved on the order; when BACK-08 finds new prices, it saves them on the items and the check runs again with the new total.

#### Scenario: Receivable issued after the last sync

- **WHEN** the ERP has an unpaid receivable of 400,000 cents for the client that the portal database does not have yet
- **THEN** the check deducts it from the available credit

#### Scenario: Receivables on more than one page

- **WHEN** the client has 120 receivables in the ERP, which the ERP returns in 3 pages
- **THEN** the check reads the 3 pages and counts every unpaid receivable

#### Scenario: ERP data is not saved

- **WHEN** the check reads a client whose limit changed in the ERP since the last sync
- **THEN** the client's limit in the portal database does not change

#### Scenario: Order invoiced after the last sync

- **WHEN** a portal order of 300,000 cents in `ENVIADO_AO_ERP` with ERP number 5001 has an ERP receivable with ERP order number 5001 that the portal database does not have yet
- **THEN** the check counts that amount once, as a receivable, and not as an unbilled order

#### Scenario: The checked order does not deduct itself

- **WHEN** the order being checked is in `ENVIANDO`
- **THEN** its total is not part of the unbilled orders amount used by its own check

#### Scenario: Sync records an invoice during the ERP read

- **WHEN** the check finds a sent order with no saved ERP invoice, the live ERP read does not return that invoice, and the sync saves it during the live read
- **THEN** the check still deducts the sent order as a reservation

### Requirement: Client no longer active

The check SHALL refuse the sending, with reason `CLIENTE_NAO_ATIVO` and the client's ERP status, when the client's status in the ERP is not `ATIVO`, and with the status "not found in the ERP" when the ERP no longer has the client. The check MUST NOT change the order's status or write a status history entry for this reason; BACK-08 returns the order to its previous status (RN-02).

#### Scenario: Client blocked after the draft

- **WHEN** a client was `ATIVO` when the draft was opened and is `BLOQUEADO` in the ERP at the moment of the check
- **THEN** the result cannot send, with reason `CLIENTE_NAO_ATIVO` and status `BLOQUEADO`, and the order's status and history do not change

#### Scenario: Inactive client

- **WHEN** the client is `INATIVO` in the ERP at the moment of the check
- **THEN** the result cannot send, with reason `CLIENTE_NAO_ATIVO` and status `INATIVO`

#### Scenario: Client removed from the ERP

- **WHEN** the ERP answers that the client does not exist
- **THEN** the result cannot send, with reason `CLIENTE_NAO_ATIVO` and the status "not found in the ERP"

### Requirement: Order within the available credit

The check SHALL let the order be sent when the client is `ATIVO` in the ERP and the order total is less than or equal to the available credit (US-006). The result SHALL carry the credit position used, the order total, and an excess of 0, and the order MUST stay in `ENVIANDO` for BACK-08 to send.

#### Scenario: Total equal to the available credit

- **WHEN** an order of 500,000 cents is checked for a client with 500,000 cents of available credit
- **THEN** the result can send, with an excess of 0

#### Scenario: Total below the available credit

- **WHEN** an order of 100,000 cents is checked for a client with 500,000 cents of available credit
- **THEN** the result can send, and the order stays in `ENVIANDO` without a new history entry

### Requirement: Order above the available credit

The check SHALL refuse the sending, with reason `CREDITO_INSUFICIENTE`, when the order total is greater than the available credit and the order does not have a valid finance approval covering its total. The result SHALL carry the credit position used, the order total, and the excess, which is the total minus the available credit, in cents. The check SHALL move the order from `ENVIANDO` to `BLOQUEADO_POR_CREDITO` and record one status history entry from `ENVIANDO` to `BLOQUEADO_POR_CREDITO` by the user who sends it, with the reason "Total acima do limite disponível" (RN-03), as the only status change of its transaction. The change MUST apply only while both the order status remains `ENVIANDO` and `atualizadoEm` matches the timestamp initially read by the check. BACK-08 MUST advance that timestamp when starting or resuming an attempt. If either condition fails, the check SHALL fail with its not-being-sent error and leave status and history intact. In particular, when the order left `ENVIANDO` during the check (for example, a sending resumed by BACK-08 after 3 minutes), the check MUST NOT change it or write a history entry, and SHALL fail with its not-being-sent error. BACK-08 only answers 422 and does not write the block. Editing the items of the blocked order brings it back to `RASCUNHO` (BACK-06).

#### Scenario: One cent above the available credit

- **WHEN** an order of 500,001 cents is checked for a client with 500,000 cents of available credit
- **THEN** the result cannot send, with reason `CREDITO_INSUFICIENTE`, an available credit of 500,000, a total of 500,001, and an excess of 1, and the order is `BLOQUEADO_POR_CREDITO` with a history entry from `ENVIANDO` to `BLOQUEADO_POR_CREDITO` by the user and the reason "Total acima do limite disponível"

#### Scenario: Two orders that pass the limit together

- **WHEN** a client with 1,000,000 cents of available credit has a first order of 600,000 cents sent to the ERP and not invoiced, and a second order of 600,000 cents in `ENVIANDO` is checked
- **THEN** the second check deducts the first order, the result cannot send, with an available credit of 400,000 and an excess of 200,000, and the second order is `BLOQUEADO_POR_CREDITO`

#### Scenario: Order no longer being sent when the block is written

- **WHEN** the check finds an order above the available credit, but the order left `ENVIANDO` while the ERP was being read
- **THEN** the check fails with its not-being-sent error, and the order's status and history are the ones it had

#### Scenario: Available credit already negative

- **WHEN** an order of 100,000 cents is checked for a client whose available credit is -50,000 cents
- **THEN** the result cannot send, with an excess of 150,000

#### Scenario: A newer attempt is already sending when the old check finishes

- **WHEN** the check finds insufficient credit after BACK-08 resumes the order in ENVIANDO with a newer atualizadoEm
- **THEN** the old check fails with its not-being-sent error and leaves the newer attempt and status history unchanged

### Requirement: Order approved by finance

When an order in `ENVIANDO` has a valid finance approval — a status history entry to `APROVADO` with no later entry to `RASCUNHO` — and the client is `ATIVO` in the ERP, the check SHALL NOT block the order for credit even when its total exceeds the available credit (RN-03), provided its total does not exceed the approved total. The result SHALL carry `podeEnviar` true, `motivo` null, the computed credit position, `totalCentavos`, and `excedenteCentavos` (total minus available credit, or 0 when it fits), and the order MUST stay in `ENVIANDO` without changing status or history. If the order returned to `RASCUNHO` after the approval, or once the finance-approval flow stores the approved total and the order total exceeds it (for example after price updates), the approval SHALL NOT cover the sending and the normal credit check SHALL block the order. A client that is not `ATIVO` MUST still be refused with `CLIENTE_NAO_ATIVO` (RN-02).

#### Scenario: Order with valid finance approval above the available credit

- **WHEN** an order of 1,500,000 cents in `ENVIANDO` has a status history entry to `APROVADO` with no later entry to `RASCUNHO`, and the client is `ATIVO` in the ERP with 500,000 cents of available credit
- **THEN** the result can send (`podeEnviar` true, `motivo` null) with `excedenteCentavos` 1,000,000 and the computed credit position, and the order stays in `ENVIANDO` without a new history entry

#### Scenario: Approved order retried after a sending error

- **WHEN** an order of 1,500,000 cents in `ENVIANDO` went through `APROVADO`, `ENVIANDO`, and `ERRO_DE_ENVIO` back to `ENVIANDO` without returning to `RASCUNHO`, and the client is `ATIVO` with 500,000 cents of available credit
- **THEN** the approval is still valid and the result can send with `excedenteCentavos` 1,000,000

#### Scenario: Approval revoked after editing back to draft

- **WHEN** an order of 1,500,000 cents in `ENVIANDO` had a status history entry to `APROVADO` followed later by an entry to `RASCUNHO`, and the client has 500,000 cents of available credit
- **THEN** the result cannot send with reason `CREDITO_INSUFICIENTE`, and the order moves to `BLOQUEADO_POR_CREDITO`

#### Scenario: Approved order for a client no longer active

- **WHEN** an order with a valid finance approval belongs to a client that is `BLOQUEADO` in the ERP
- **THEN** the result cannot send with reason `CLIENTE_NAO_ATIVO` and status `BLOQUEADO`

### Requirement: ERP unavailable during the check

When the ERP is unavailable or its usage limit is reached while the check reads the client or its receivables, the check SHALL fail with an error of its own that tells that credit could not be checked, and MUST NOT change the order or write a status history entry. Without a completed check, the order MUST NOT be sent.

#### Scenario: ERP down

- **WHEN** the ERP does not answer while the check reads the client's receivables
- **THEN** the check fails with its credit-not-checked error, and the order's status and history do not change

#### Scenario: ERP usage limit

- **WHEN** the ERP answers that its usage limit was reached
- **THEN** the check fails with its credit-not-checked error, and the order's status and history do not change
