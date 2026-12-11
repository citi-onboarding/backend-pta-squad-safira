## REMOVED Requirements

### Requirement: Weekly revenue

**Reason**: The dashboard shows the week's sales (orders placed) instead of the revenue of the receivables issued in the week (BACK-15, the DistriLux answer of 2026-12-08). The receivable rules of the old requirement no longer apply.
**Migration**: Read `vendasCentavos` of `GET /painel/semana`, specified by "Weekly sales"; `faturamentoCentavos` is no longer returned.

### Requirement: Revenue by salesperson and by state

**Reason**: The split follows the week's sales instead of the revenue (BACK-15).
**Migration**: Read the split specified by "Sales by salesperson and by state".

## ADDED Requirements

### Requirement: Weekly sales

The sales of a week SHALL be the sum, in cents, of the value of the orders placed in that week, as the sales manager defined on 2026-12-02 (question 16) (RN-13). An order is identified by its number, which the spreadsheet and the ERP share, whatever client a later source records it under. Each order MUST count once, on one day, for the client of the source that counts it, from the first of these sources that knows it:

1. an order of the spreadsheet history, on its date, with the sum of quantity times unit price of its lines that are not cancelled; an order whose lines are all cancelled counts nothing;
2. an order the portal sent to the ERP, on the calendar day in America/Recife when it reached `ENVIADO_AO_ERP`, with its total;
3. an order known only from its ERP receivables, because it was placed directly in the ERP, on the earliest issue date of its receivables, with the sum of their values, whatever their status.

Receivables loaded from the spreadsheet MUST NOT count: the spreadsheet orders already cover their period, and their order numbers are not guaranteed to follow the ERP numbering. An order of the portal that has not reached the ERP (draft, blocked by credit, send error, waiting for finance, refused) MUST NOT count. A credit note is a receivable with a negative value: it reduces only an order known only from its receivables, so a sum MAY be zero or negative; it does not reduce an order counted from the spreadsheet or the portal. The variation SHALL be the sales of the week minus the sales of the previous week, divided by the sales of the previous week, times 100, rounded to one decimal place; it SHALL be `null` when the sales of the previous week are zero or negative, because dividing by them would give no meaningful percentage or would invert the sign.

#### Scenario: Spreadsheet order with a cancelled line

- **WHEN** a spreadsheet order dated 2026-09-29 has a line of 2 × R$ 100,00 and a cancelled line of 1 × R$ 50,00
- **THEN** the sales of its week count R$ 200,00 for it

#### Scenario: Order sent by the portal

- **WHEN** an order of R$ 1.500,00 reached `ENVIADO_AO_ERP` at 23:30 in Recife on Sunday 2026-12-06 (02:30 UTC on Monday)
- **THEN** it counts R$ 1.500,00 in the week from 2026-11-30 to 2026-12-06

#### Scenario: Portal order with receivables

- **WHEN** an order sent by the portal on 2026-12-01 has two receivables issued on 2026-12-09
- **THEN** it counts once, in the week of 2026-12-01, with the order's total, and its receivables add nothing

#### Scenario: Order known only from its receivables

- **WHEN** ERP order 50123 has no spreadsheet line and was not sent by the portal, and has receivables of R$ 300,00 issued on 2026-10-14 and R$ 300,00 issued on 2026-11-14
- **THEN** it counts R$ 600,00 in the week of 2026-10-14

#### Scenario: Spreadsheet receivable

- **WHEN** a receivable loaded from the spreadsheet, of R$ 100,00 issued on 2026-11-18, points to order `041101`, which matches no spreadsheet order as written
- **THEN** it adds nothing to the sales of its week

#### Scenario: Receivable under another client code

- **WHEN** spreadsheet order 41101 of one client and portal order 70101 of another have ERP receivables issued under a third client
- **THEN** each order counts once, for the client of the spreadsheet or the portal, and the third client's sales add nothing for them

#### Scenario: Portal order with an ERP number and no send entry

- **WHEN** a portal order has ERP number 70102 but no `ENVIADO_AO_ERP` history entry, and an ERP receivable of R$ 250,00 for order 70102 was issued on 2026-11-20
- **THEN** order 70102 counts R$ 250,00 in the week of 2026-11-20, from its receivable

#### Scenario: Spreadsheet order billed in a later week

- **WHEN** spreadsheet order 41001 is dated 2026-11-03 and its receivable was issued by the ERP on 2026-11-10
- **THEN** it counts once, in the week of 2026-11-03, from the spreadsheet, and the week of 2026-11-10 counts nothing for it

#### Scenario: Order not yet in the ERP

- **WHEN** a portal order is a draft, blocked by credit, or in send error during the week
- **THEN** it does not count

#### Scenario: Sales grew

- **WHEN** the previous week had R$ 1.000,00 and the week has R$ 1.125,00
- **THEN** the variation is 12.5

#### Scenario: Sales fell with a long fraction

- **WHEN** the previous week had R$ 3,00 and the week has R$ 2,00
- **THEN** the variation is -33.3

#### Scenario: No sales in the previous week

- **WHEN** the previous week had no order
- **THEN** the variation is `null`

#### Scenario: Negative sales in the previous week

- **WHEN** the previous week had R$ -50,00, because an order known only from its receivables had a credit note larger than its receivables, and the week has R$ 100,00
- **THEN** the variation is `null`, not -300

### Requirement: Sales by salesperson and by state

The sales of the week SHALL also be split by the salesperson code and by the state (UF) of the order's client, as the client is now. Each salesperson entry SHALL carry the name of the active portal user with the `VENDEDOR` role and that code, or `null` when there is none. Only salespeople and states with orders in the week SHALL be listed, even when their sum is zero or negative, from the largest sales to the smallest, then by salesperson code or by state. The entries of each list MUST add up to the sales of the week.

#### Scenario: Split by salesperson and by state

- **WHEN** a week has orders of clients of two salespeople in two states, from the spreadsheet, from the portal, and known only from receivables
- **THEN** each salesperson and each state has the sum of its clients' orders, and each list adds up to the sales of the week

#### Scenario: Salesperson without an active portal user

- **WHEN** a week has sales to clients whose salesperson code belongs to no active portal salesperson
- **THEN** that salesperson entry has the code and no name

#### Scenario: Salesperson without sales

- **WHEN** a salesperson's clients placed no order in the week
- **THEN** that salesperson is not listed
