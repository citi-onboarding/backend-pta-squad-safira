## MODIFIED Requirements

### Requirement: Search results page by page

The system SHALL return at most 60 clients per page, ordered by company name, together with the page number, the page size, and the total number of matching clients. Pages SHALL start at 1. Each client in the list SHALL carry its id, ERP code, company name, CNPJ, city, state, status, salesperson code, salesperson name when an active portal user has that code, and its available credit in cents, computed by the same rule as the client profile's credit position, unbilled orders included. An invalid page number or a term longer than 100 characters MUST be rejected.

#### Scenario: More clients than one page

- **WHEN** 61 clients match the search
- **THEN** the first page has 60 clients and the total is 61

#### Scenario: Second page

- **WHEN** a user asks for page 2 of a search with 61 matches
- **THEN** the page has the 61st client in company name order

#### Scenario: Available credit in the list

- **WHEN** a client with a credit limit of 1,000,000 cents has 300,000 cents of unpaid ERP receivables
- **THEN** that client appears in the list with an available credit of 700,000 cents

#### Scenario: Available credit in the list with an unbilled order

- **WHEN** a client with a credit limit of 1,000,000 cents has 300,000 cents of unpaid ERP receivables and a portal order of 200,000 cents in `ENVIADO_AO_ERP` that no receivable mentions
- **THEN** that client appears in the list with an available credit of 500,000 cents, the same as in its profile

#### Scenario: Invalid page

- **WHEN** a user asks for page 0 or a page that is not a whole number
- **THEN** the system responds 400

#### Scenario: Term too long

- **WHEN** a user searches with a term of 101 characters
- **THEN** the system responds 400
