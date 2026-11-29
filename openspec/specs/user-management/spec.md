# user-management Specification

## Purpose

Lets administrators manage portal users, including the ERP salesperson name that links a salesperson to their client portfolio.

## Requirements

### Requirement: Salesperson linked to an ERP salesperson name

The salesperson code of a user (`codigoVendedor`) SHALL be the salesperson name exactly as the ERP writes it in its clients. When an administrator creates a user with a salesperson code, or changes a user's salesperson code to a new value, the system MUST accept it only if at least one client in the portal has that salesperson; otherwise it SHALL respond 422 and write nothing. A salesperson code that is not being changed MUST NOT be checked again.

#### Scenario: Salesperson with an ERP salesperson name

- **WHEN** an administrator creates a salesperson whose salesperson code is the salesperson of at least one client
- **THEN** the system responds 201, and the salesperson sees that client in their portfolio

#### Scenario: Salesperson name with another spelling

- **WHEN** an administrator creates a salesperson whose salesperson code is the salesperson of no client
- **THEN** the system responds 422 and creates nothing

#### Scenario: New salesperson code unknown to the ERP

- **WHEN** an administrator changes a user's salesperson code to a name that is the salesperson of no client
- **THEN** the system responds 422 and changes nothing

#### Scenario: Salesperson renamed in the ERP

- **WHEN** an administrator changes only the name, role, or active flag of a salesperson whose stored salesperson code is no longer the salesperson of any client
- **THEN** the system responds 200 and keeps the stored salesperson code

#### Scenario: Seeded salesperson

- **WHEN** the development seed runs
- **THEN** the seeded salesperson's code is the salesperson name of the seeded clients
