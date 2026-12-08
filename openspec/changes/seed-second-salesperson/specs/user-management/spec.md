## MODIFIED Requirements

### Requirement: Development users

The development seed SHALL create one user for each of the four roles and a second salesperson, with passwords read only from environment variables. Each seeded salesperson MUST own at least one seeded client that the other does not.

#### Scenario: Seeded users sign in

- **WHEN** the seed runs with the password variables set
- **THEN** each of the five seeded users can sign in with the password from the environment

#### Scenario: Seeded salespeople have separate portfolios

- **WHEN** the seed runs
- **THEN** Patrícia and Juliana are salespeople, and each one's salesperson code is the salesperson of at least one seeded client

#### Scenario: Missing password variable

- **WHEN** the seed runs without the password variables
- **THEN** the seed stops with a clear error and creates no user with a default password
