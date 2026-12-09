## ADDED Requirements

### Requirement: Customer contract expiry in the profile

An authorized GET /clientes/{id} response SHALL include the required field `contratoVencidoEm` with the customer-level expiry date defined by expired-contract-orders, or null.

#### Scenario: Salesperson reads an expired customer

- **WHEN** a salesperson reads a customer in their portfolio whose latest contract ended yesterday
- **THEN** the profile returns that end date as YYYY-MM-DD

#### Scenario: Customer has no contracts

- **WHEN** the salesperson reads an authorized customer without contracts
- **THEN** the field is present with value null

#### Scenario: Customer outside the portfolio

- **WHEN** a salesperson requests another portfolio's customer
- **THEN** the API returns the existing 404 without disclosing a contract date
