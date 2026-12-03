## MODIFIED Requirements

### Requirement: Credit position

The system SHALL show, in cents, the credit limit, the open amount (unpaid ERP receivables not yet due), the overdue amount (unpaid ERP receivables whose due date is before today in the America/Recife time zone), the unbilled orders amount, and the available credit, which is the credit limit minus the open amount minus the overdue amount minus the unbilled orders amount (RN-01, RN-13). Paid receivables and receivables loaded from the old spreadsheet MUST NOT count in the open or overdue amounts. The unbilled orders amount SHALL be the sum of the totals of the client's portal orders in `ENVIADO_AO_ERP` whose ERP order number appears in no saved ERP receivable (origin `ERP`), of any client, whatever its status, plus the totals of the client's portal orders in `ENVIANDO`, `AGUARDANDO_FINANCEIRO`, and `APROVADO`; orders in any other status MUST NOT count. Keeping `AGUARDANDO_FINANCEIRO` and `APROVADO` in the unbilled orders reserves credit while finance decides (PM decision of 2026-12-02), and refusing the order (`RECUSADO`) releases that credit. The ERP order number identifies the order in the whole ERP, so a receivable of another client code also releases it. Receivables loaded from the old spreadsheet MUST NOT release an order: their order numbers come from the old process and could repeat a number the ERP gives a new portal order, and every portal order is invoiced by the ERP. ERP order numbers SHALL be compared as the decimal text of the ERP's integer, without leading zeros or spaces, which is how the receivables sync saves `pedidoErp` and how the order's ERP number MUST be saved. An order in `ENVIADO_AO_ERP` without an ERP number SHALL count as unbilled, since no receivable can release it. This deduction is a deviation from RN-01 approved by the PM on 2026-11-30, so that two orders that fit the limit one at a time cannot pass it together. An unpaid ERP credit note is a receivable with a negative value, so the open and overdue amounts MAY be negative, as the PM decided for the dashboard sums in the review of #28. The available credit MAY be negative.

#### Scenario: Client without receivables

- **WHEN** a client with a credit limit of 2,000,000 cents has no receivables and no orders
- **THEN** the open amount is 0, the overdue amount is 0, the unbilled orders amount is 0, and the available credit is 2,000,000 cents

#### Scenario: Client with open and overdue receivables

- **WHEN** a client with a credit limit of 2,000,000 cents has an unpaid receivable of 500,000 cents due tomorrow and an unpaid receivable of 300,000 cents due yesterday
- **THEN** the open amount is 500,000, the overdue amount is 300,000, and the available credit is 1,200,000 cents

#### Scenario: Paid receivable

- **WHEN** a client with a credit limit of 2,000,000 cents has only a paid receivable of 500,000 cents
- **THEN** the available credit is 2,000,000 cents

#### Scenario: Spreadsheet receivable

- **WHEN** a client has an unpaid receivable of 400,000 cents loaded from the old spreadsheet
- **THEN** that receivable does not change the open amount, the overdue amount, or the available credit

#### Scenario: Unpaid receivables above the limit

- **WHEN** a client with a credit limit of 1,000,000 cents has unpaid ERP receivables of 1,250,000 cents
- **THEN** the available credit is -250,000 cents

#### Scenario: Receivable due today

- **WHEN** an unpaid receivable is due today
- **THEN** it counts in the open amount and not in the overdue amount

#### Scenario: Order sent and not invoiced

- **WHEN** a client with a credit limit of 2,000,000 cents has no receivables and one portal order of 300,000 cents in `ENVIADO_AO_ERP` with ERP number 5001, and no receivable has ERP order number 5001
- **THEN** the unbilled orders amount is 300,000 and the available credit is 1,700,000 cents

#### Scenario: Order already invoiced

- **WHEN** the ERP invoiced that order, so the client has an unpaid ERP receivable of 300,000 cents due tomorrow with ERP order number 5001
- **THEN** the open amount is 300,000, the unbilled orders amount is 0, and the available credit is 1,700,000 cents, so the order counts once

#### Scenario: Order invoiced under another client code

- **WHEN** the only receivable with ERP order number 5001 belongs to another client
- **THEN** the order does not count in the unbilled orders amount

#### Scenario: Spreadsheet receivable with the same order number

- **WHEN** a client has a portal order of 300,000 cents in `ENVIADO_AO_ERP` with ERP number 5001, and the only receivable with order number 5001 was loaded from the old spreadsheet
- **THEN** the unbilled orders amount includes 300,000 cents

#### Scenario: Sent order without an ERP number

- **WHEN** a client has a portal order of 300,000 cents in `ENVIADO_AO_ERP` without an ERP number
- **THEN** the unbilled orders amount includes 300,000 cents

#### Scenario: Invoiced order already paid

- **WHEN** the only receivable with ERP order number 5001 is paid
- **THEN** the order does not count in the unbilled orders amount

#### Scenario: Order being sent

- **WHEN** a client has a portal order of 200,000 cents in `ENVIANDO`
- **THEN** the unbilled orders amount includes 200,000 cents

#### Scenario: Order waiting for finance

- **WHEN** a client has a portal order of 200,000 cents in `AGUARDANDO_FINANCEIRO`
- **THEN** the unbilled orders amount includes 200,000 cents

#### Scenario: Order approved by finance

- **WHEN** a client has a portal order of 200,000 cents in `APROVADO`
- **THEN** the unbilled orders amount includes 200,000 cents

#### Scenario: Orders that do not use credit

- **WHEN** a client has portal orders in `RASCUNHO`, `BLOQUEADO_POR_CREDITO`, `ERRO_DE_ENVIO`, and `RECUSADO`
- **THEN** none of them changes the unbilled orders amount or the available credit

#### Scenario: Unpaid credit note

- **WHEN** a client with a credit limit of 1,000,000 cents has only an unpaid ERP credit note of -5,000 cents due tomorrow
- **THEN** the open amount is -5,000 and the available credit is 1,005,000 cents, and the profile answers 200
