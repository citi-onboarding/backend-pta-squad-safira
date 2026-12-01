## ADDED Requirements

### Requirement: Access to the product search

The system SHALL let salespeople and the sales manager search products. A request without a session MUST be rejected with `401`, and the finance role and the administrator MUST be rejected with `403`.

#### Scenario: Salesperson or sales manager searches

- **WHEN** a salesperson or a sales manager searches products
- **THEN** the system responds 200 with a page of products

#### Scenario: Request without a session

- **WHEN** a request without a session searches products
- **THEN** the system responds 401

#### Scenario: Role without access to products

- **WHEN** a finance user or an administrator searches products
- **THEN** the system responds 403

### Requirement: Search of active products by description or code

The system SHALL return only active products. It SHALL match the search term against part of the description and part of the ERP code, ignoring letter case and surrounding spaces. The characters `%` and `_` in the term MUST match only themselves. An empty or missing term SHALL return every active product.

#### Scenario: Partial description in different letter case

- **WHEN** a user searches for "cabo flex" and the active product "Cabo Flexível 2,5mm" exists
- **THEN** the result contains that product

#### Scenario: ERP code

- **WHEN** a user searches for "p9001" and the active product with code "P9001" exists
- **THEN** the result contains that product

#### Scenario: Inactive product

- **WHEN** a user searches for the exact code of an inactive product
- **THEN** the system responds 200 with an empty list and a total of 0

#### Scenario: Wildcard characters are plain characters

- **WHEN** a user searches for "%" or "_" and no active product has that character in its description or code
- **THEN** the system responds 200 with an empty list and a total of 0

#### Scenario: Empty search

- **WHEN** a user searches without a term
- **THEN** the system responds 200 with the active products, and the total is the number of active products

### Requirement: Product results page by page

The system SHALL return at most 20 products per page, ordered by description, together with the page number, the page size, and the total number of matching products. Pages SHALL start at 1. Each product SHALL carry its id, ERP code, description, category, unit, and table price in cents. An invalid page number or a term longer than 100 characters MUST be rejected with `400`.

#### Scenario: Second page

- **WHEN** 21 active products match and a user asks for page 2
- **THEN** the system responds 200 with 1 product, `pagina` 2, `tamanhoPagina` 20, and `total` 21

#### Scenario: Invalid page

- **WHEN** a user asks for page 0, a negative page, or a page that is not a number
- **THEN** the system responds 400

#### Scenario: Term too long

- **WHEN** a user searches for a term of 101 characters
- **THEN** the system responds 400
