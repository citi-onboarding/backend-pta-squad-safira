## MODIFIED Requirements

### Requirement: Current user

The system SHALL return the signed-in user's `id`, `nome`, `papel`, and `substituicoesEmVigor` to a request with a valid session. `substituicoesEmVigor` SHALL list the portfolios the user covers today, ordered by the covered salesperson's name, each with the substitution `id`, `vendedorNome`, `codigoVendedor`, and `fim` (YYYY-MM-DD). It MUST be empty for a user who covers nobody and for any role other than salesperson. The sign-in answer SHALL keep only `id`, `nome`, and `papel`.

#### Scenario: Request with a valid session

- **WHEN** a signed-in user who covers nobody asks for the current user
- **THEN** the system responds 200 with that user's `id`, `nome`, `papel`, and an empty `substituicoesEmVigor`

#### Scenario: Substitute asks for the current user

- **WHEN** a salesperson covering Patrícia Lins today asks for the current user
- **THEN** `substituicoesEmVigor` has one entry with Patrícia's name, the code "Patrícia Lins", and the last day of the substitution

#### Scenario: Covered salesperson and sales manager

- **WHEN** the covered salesperson or the sales manager asks for the current user
- **THEN** `substituicoesEmVigor` is empty

#### Scenario: Request without a session

- **WHEN** a request without a session cookie asks for the current user
- **THEN** the system responds 401

#### Scenario: Tampered session cookie

- **WHEN** a request sends a session cookie whose content was changed
- **THEN** the system responds 401

### Requirement: Salesperson portfolio

A salesperson MUST only access clients whose ERP salesperson code is the salesperson's own code (RN-08) or the code of a salesperson they cover today. The sales manager and the finance role SHALL access clients of every portfolio. The salesperson being covered SHALL keep access to their own portfolio.

#### Scenario: Client from another portfolio

- **WHEN** a salesperson tries to access a client that belongs to a portfolio they neither own nor cover today
- **THEN** access is denied

#### Scenario: Client from the own portfolio

- **WHEN** a salesperson accesses a client whose salesperson code matches their own
- **THEN** access is allowed

#### Scenario: Client from a covered portfolio

- **WHEN** a salesperson accesses a client of a salesperson they cover today
- **THEN** access is allowed

#### Scenario: Manager or finance

- **WHEN** a sales manager or a finance user accesses a client of any portfolio
- **THEN** access is allowed

#### Scenario: Salesperson without a salesperson code

- **WHEN** a salesperson without a salesperson code, who covers nobody, tries to access any client, including a client without a salesperson
- **THEN** access is denied

#### Scenario: Administrator

- **WHEN** an administrator tries to access any client
- **THEN** access is denied, because PRD section 4.2 does not give this role access to clients, and the prototype shows the administrator only users, the history load, and the ERP sync

#### Scenario: Salesperson lists clients

- **WHEN** a salesperson lists or searches clients
- **THEN** only clients of their own portfolio and of the portfolios they cover today are included

#### Scenario: Manager or finance lists clients

- **WHEN** a sales manager or a finance user lists or searches clients
- **THEN** clients of every portfolio are included

#### Scenario: Listing without a portfolio

- **WHEN** a salesperson without a salesperson code who covers nobody, or an administrator, lists or searches clients
- **THEN** no client is included
