# sales-dashboard Specification

## Purpose

Gives the sales manager and the finance team the weekly sales numbers that replace the manual Monday report: revenue by week, salesperson, and state, the clients with overdue receivables, and the churn-risk counts (US-013, US-014, US-016, RN-17).

## Requirements

### Requirement: Dashboard access

The dashboard routes SHALL require a session and SHALL answer only to the sales manager (`GERENTE`) and the finance role (`FINANCEIRO`) (PRD 4.2). Every other role MUST receive 403, and a request without a session MUST receive 401.

#### Scenario: Sales manager or finance opens the dashboard

- **WHEN** a sales manager or a finance user asks for the weekly summary or the overdue clients
- **THEN** the system responds 200

#### Scenario: Salesperson or administrator opens the dashboard

- **WHEN** a salesperson or an administrator asks for the weekly summary or the overdue clients
- **THEN** the system responds 403

#### Scenario: Request without a session

- **WHEN** a request without a session asks for the weekly summary or the overdue clients
- **THEN** the system responds 401

### Requirement: Week of the summary

The weekly summary SHALL cover the Monday-to-Sunday week that contains the requested date (`data`, `YYYY-MM-DD`), and the previous week SHALL be the seven days before it. Without a date, or with an empty one, the week SHALL be the one that contains today in the America/Recife time zone. The response SHALL carry the first and last day of both weeks as `YYYY-MM-DD`. A date that is not a valid calendar date in that format MUST answer 400.

#### Scenario: Date in the middle of a week

- **WHEN** the summary is asked for 2026-11-26, a Thursday
- **THEN** the week runs from 2026-11-23 to 2026-11-29 and the previous week from 2026-11-16 to 2026-11-22

#### Scenario: Sunday belongs to the week that started on Monday

- **WHEN** the summary is asked for 2026-11-29, a Sunday
- **THEN** the week runs from 2026-11-23 to 2026-11-29

#### Scenario: No date late on Sunday evening in Recife

- **WHEN** the summary is asked without a date at 2026-11-30T01:30:00Z, which is still Sunday 2026-11-29 in Recife
- **THEN** the week runs from 2026-11-23 to 2026-11-29

#### Scenario: Empty date

- **WHEN** the summary is asked with an empty date (`data=`)
- **THEN** the week is the one that contains today in Recife, as without a date

#### Scenario: Invalid date

- **WHEN** the summary is asked for `2026-02-30` or `30/11/2026`
- **THEN** the system responds 400

### Requirement: Weekly revenue

The revenue of a week SHALL be the sum, in cents, of the value of every receivable whose issue date falls in that week, from the ERP or from the spreadsheet history, whatever its status (RN-17, RN-13). A receivable MUST count once. A credit note is a receivable with a negative value, so a revenue sum MAY be zero or negative. The variation SHALL be the revenue of the week minus the revenue of the previous week, divided by the revenue of the previous week, times 100, rounded to one decimal place; it SHALL be `null` when the revenue of the previous week is zero or negative, because dividing by it would give no meaningful percentage or would invert the sign.

#### Scenario: Week that crosses 01/10/2026

- **WHEN** a week has a spreadsheet receivable issued on 2026-09-30 and an ERP receivable issued on 2026-10-01
- **THEN** the revenue of the week is the sum of both

#### Scenario: Receivable present in both sources

- **WHEN** a receivable issued on 2026-10-02 came from the spreadsheet and was later rewritten by the ERP with the same number and installment
- **THEN** the revenue of its week counts it once

#### Scenario: Paid and unpaid receivables

- **WHEN** a week has a paid receivable and an open receivable
- **THEN** the revenue of the week counts both

#### Scenario: Revenue grew

- **WHEN** the previous week had R$ 1.000,00 and the week has R$ 1.125,00
- **THEN** the variation is 12.5

#### Scenario: Revenue fell with a long fraction

- **WHEN** the previous week had R$ 3,00 and the week has R$ 2,00
- **THEN** the variation is -33.3

#### Scenario: No revenue in the previous week

- **WHEN** the previous week had no receivable issued
- **THEN** the variation is `null`

#### Scenario: Negative revenue in the previous week

- **WHEN** the previous week had R$ -50,00, because a credit note was larger than the receivables issued, and the week has R$ 100,00
- **THEN** the variation is `null`, not -300

### Requirement: Revenue by salesperson and by state

The revenue of the week SHALL also be split by the salesperson code and by the state (UF) of the receivable's client, as the client is now (the receivable does not keep its salesperson). Each salesperson entry SHALL carry the name of the active portal user with the `VENDEDOR` role and that code, or `null` when there is none. Only salespeople and states with receivables issued in the week SHALL be listed, even when their sum is zero or negative because of a credit note, from the largest revenue to the smallest, then by salesperson code or by state. The entries of each list MUST add up to the revenue of the week.

#### Scenario: Split by salesperson and by state

- **WHEN** a week has receivables of clients of two salespeople in two states
- **THEN** each salesperson and each state has the sum of its clients' receivables, and each list adds up to the revenue of the week

#### Scenario: Salesperson without an active portal user

- **WHEN** a week has revenue from clients whose salesperson code belongs to no active portal salesperson
- **THEN** that salesperson entry has the code and no name

#### Scenario: Salesperson without revenue

- **WHEN** a salesperson's clients had no receivable issued in the week
- **THEN** that salesperson is not listed

### Requirement: Overdue clients

A client SHALL count as overdue when it has an unpaid ERP receivable whose due date is before today in the America/Recife time zone, the same rule as the client profile; receivables from the spreadsheet MUST NOT count. An overdue credit note counts as such a receivable, so an overdue amount MAY be zero or negative. The weekly summary SHALL carry the number of overdue clients and the sum, in cents, of their overdue receivables, always relative to today, whatever the requested week. The overdue clients route SHALL list each overdue client with its id, ERP code, company name, salesperson name (as in the revenue by salesperson), overdue amount, and largest delay in days, from the largest delay to the smallest, then by the largest overdue amount, then by company name. It SHALL accept an optional salesperson code (`vendedor`) and list only that salesperson's clients; a code without overdue clients SHALL answer an empty list, and an empty or blank code SHALL be treated as no filter.

#### Scenario: Due date decides, not the ERP status

- **WHEN** an unpaid ERP receivable fell due yesterday but the ERP still says it is open
- **THEN** its client is overdue

#### Scenario: Receivable due today

- **WHEN** a client's only unpaid ERP receivable is due today
- **THEN** the client is not overdue

#### Scenario: Paid or spreadsheet receivable

- **WHEN** a client's only past-due receivables are paid or came from the spreadsheet
- **THEN** the client is not overdue

#### Scenario: Same result as the client profile

- **WHEN** the dashboard and the client profile rule read the same receivables
- **THEN** the overdue amount of each client is the same in both

#### Scenario: Largest delay first

- **WHEN** one client has a receivable 30 days overdue and another one 5 days overdue
- **THEN** the client 30 days overdue comes first, with 30 as its largest delay

#### Scenario: Filter by salesperson

- **WHEN** the overdue clients are asked for one salesperson code
- **THEN** only overdue clients of that salesperson are listed

#### Scenario: Salesperson without overdue clients

- **WHEN** the overdue clients are asked for a salesperson code that has no overdue client
- **THEN** the system responds 200 with an empty list

#### Scenario: Empty salesperson filter

- **WHEN** the overdue clients are asked with an empty or blank salesperson code
- **THEN** every overdue client is listed, as without the filter

### Requirement: Churn-risk counts

The weekly summary SHALL count the clients in the high (`ALTO`) and medium (`MEDIO`) churn-risk bands, taking for each client only its most recent risk calculation, and SHALL carry the time of the most recent of those calculations. While no risk was calculated, the counts SHALL be 0 and the time `null`.

#### Scenario: No risk calculated yet

- **WHEN** no churn risk was calculated
- **THEN** the high and medium counts are 0 and the calculation time is `null`

#### Scenario: Only the latest calculation of each client counts

- **WHEN** a client was high risk on 2026-11-20 and low risk on 2026-11-27, and another client was medium risk on 2026-11-27
- **THEN** the high count is 0, the medium count is 1, and the calculation time is 2026-11-27

### Requirement: Receivables freshness

The weekly summary SHALL carry the end time of the last complete receivables sync (ended `SUCESSO` or `PARCIAL`, as in the client profile), or `null` when no receivables sync is complete.

#### Scenario: Complete receivables sync

- **WHEN** the latest receivables sync ended `PARCIAL` at 10:05 after one that ended `SUCESSO` at 09:05
- **THEN** the summary shows 10:05

#### Scenario: No complete receivables sync

- **WHEN** no receivables sync ended `SUCESSO` or `PARCIAL`
- **THEN** the summary shows no sync time
