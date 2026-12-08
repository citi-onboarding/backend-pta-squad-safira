## MODIFIED Requirements

### Requirement: Overdue clients

A client SHALL count as overdue when it has an unpaid ERP receivable whose due date is before today in the America/Recife time zone, the same rule as the client profile; receivables from the spreadsheet MUST NOT count. An overdue credit note counts as such a receivable, so an overdue amount MAY be zero or negative. The weekly summary SHALL carry the number of overdue clients and the sum, in cents, of their overdue receivables, always relative to today, whatever the requested week. The overdue clients route SHALL list each overdue client with its id, ERP code, company name, salesperson code as the ERP writes it (the value the salesperson filter accepts), salesperson name (the name of the active portal user with the `VENDEDOR` role and that code, or `null` when there is none), overdue amount, and largest delay in days, from the largest delay to the smallest, then by the largest overdue amount, then by company name. It SHALL accept an optional salesperson code (`vendedor`) and list only that salesperson's clients; a code without overdue clients SHALL answer an empty list, and an empty or blank code SHALL be treated as no filter.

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

#### Scenario: Salesperson code of each overdue client

- **WHEN** an overdue client's salesperson code is "Patrícia Lins" and an active portal salesperson has that code
- **THEN** the item carries "Patrícia Lins" as its salesperson code and the portal user's name as its salesperson name

#### Scenario: Salesperson without an active portal user

- **WHEN** an overdue client's salesperson code belongs to no active portal salesperson
- **THEN** the item carries the salesperson code and no salesperson name

#### Scenario: Code from the list as the filter

- **WHEN** the overdue clients are asked with the salesperson code of one of the listed items
- **THEN** only the overdue clients with that salesperson code are listed
