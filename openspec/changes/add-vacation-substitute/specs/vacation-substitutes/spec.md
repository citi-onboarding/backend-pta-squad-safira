## ADDED Requirements

### Requirement: Only the sales manager manages substitutions

Listing substitutions and salespeople, creating a substitution, and ending one SHALL be allowed only to the sales manager. Salespeople, the finance role, and the administrator MUST receive 403, and a request without a session MUST receive 401.

#### Scenario: Other roles

- **WHEN** a salesperson, a finance user, or an administrator calls any substitution operation
- **THEN** the system responds 403 and nothing is changed

#### Scenario: No session

- **WHEN** a request without a session calls any substitution operation
- **THEN** the system responds 401

### Requirement: Choose among active salespeople

The system SHALL list, for the sales manager, the active users with the salesperson role and a salesperson code, ordered by name, each with `id`, `nome`, and `codigoVendedor`.

#### Scenario: Inactive users and other roles

- **WHEN** the sales manager lists the salespeople
- **THEN** inactive users, users without a code, and users of other roles are not included

### Requirement: Create a substitution

The sales manager SHALL create a substitution with the covered salesperson, the substitute, the first day, and the last day. Both users MUST be active salespeople with a salesperson code and MUST be different. The last day MUST NOT be before the first day, and the first day MUST NOT be before today in America/Recife. The system SHALL record who created it and when, and answer 201 with the substitution.

#### Scenario: Valid substitution

- **WHEN** the sales manager names Juliana to cover Patrícia from tomorrow to the next week
- **THEN** the system responds 201 with both salespeople, the two dates, and `situacao` `AGENDADA`

#### Scenario: One day starting today

- **WHEN** the first and the last day are both today
- **THEN** the system responds 201 with `situacao` `EM_VIGOR`

#### Scenario: Malformed body

- **WHEN** the body misses a field, has an unknown field, or has a value that is not a uuid or a calendar date
- **THEN** the system responds 400

#### Scenario: Invalid salesperson

- **WHEN** either user does not exist, is inactive, is not a salesperson, or has no salesperson code
- **THEN** the system responds 422 with the code `VENDEDOR_INVALIDO`

#### Scenario: Same salesperson

- **WHEN** the covered salesperson and the substitute are the same user
- **THEN** the system responds 422 with the code `MESMO_VENDEDOR`

#### Scenario: Invalid period

- **WHEN** the last day is before the first day, or the first day is before today
- **THEN** the system responds 422 with the code `PERIODO_INVALIDO`

### Requirement: No overlapping substitutions of the same salesperson

Two substitutions of the same covered salesperson that have not been ended MUST NOT have a day in common, even when they are requested at the same time. Other overlaps SHALL be accepted.

#### Scenario: Overlapping period

- **WHEN** the covered salesperson already has a substitution that has not been ended and the new period shares at least one day with it
- **THEN** the system responds 409 with the code `SUBSTITUICAO_SOBREPOSTA`

#### Scenario: Adjacent period or ended substitution

- **WHEN** the new period starts the day after the existing one, or the existing one was ended
- **THEN** the substitution is created

#### Scenario: Two simultaneous requests

- **WHEN** two requests for overlapping periods of the same salesperson arrive at the same time
- **THEN** exactly one is created and the other receives 409

#### Scenario: Same substitute for two salespeople

- **WHEN** one salesperson is named to cover two others in the same period
- **THEN** both substitutions are created

### Requirement: List current and future substitutions

The system SHALL list, for the sales manager, the substitutions that have not been ended and whose last day is today or later, ordered by first day and then by the covered salesperson's name. Each SHALL carry `id`, the covered salesperson and the substitute with `id`, `nome`, and `codigoVendedor`, `inicio`, `fim`, `criadoEm`, and `situacao`. `situacao` SHALL be `SEM_EFEITO`, whatever the dates, when the substitution gives no coverage because the covered user is no longer an active salesperson with a code, or the substitute is no longer an active salesperson. Otherwise it is `EM_VIGOR` when the first day is today or earlier and `AGENDADA` when it is later. Each item SHALL also carry `motivoSemEfeito`, which MUST be null unless `situacao` is `SEM_EFEITO` and is otherwise the first that applies of `VENDEDOR_INATIVO`, `VENDEDOR_NAO_E_VENDEDOR`, `VENDEDOR_SEM_CODIGO`, `SUBSTITUTO_INATIVO`, and `SUBSTITUTO_NAO_E_VENDEDOR`, where `VENDEDOR` names the covered user.

#### Scenario: Past and ended substitutions

- **WHEN** a substitution ended yesterday or was ended by the manager
- **THEN** it is not listed

#### Scenario: Substitution without effect

- **WHEN** after a substitution is created the covered salesperson becomes inactive or loses the salesperson code, or the substitute becomes inactive or stops being a salesperson
- **THEN** it is still listed, with `situacao` `SEM_EFEITO` and the `motivoSemEfeito` of that cause, and the sales manager can end it with 204

#### Scenario: More than one cause

- **WHEN** the covered salesperson and the substitute are both inactive
- **THEN** `motivoSemEfeito` is `VENDEDOR_INATIVO`

#### Scenario: Covered user left the role and the code

- **WHEN** the covered user stops being a salesperson and loses the salesperson code in the same change
- **THEN** `motivoSemEfeito` is `VENDEDOR_NAO_E_VENDEDOR`

#### Scenario: Substitution with effect

- **WHEN** a substitution is in force or scheduled and gives coverage
- **THEN** `motivoSemEfeito` is null

#### Scenario: Order of the list

- **WHEN** there are substitutions with different and equal first days
- **THEN** they are ordered by first day, and equal days by the covered salesperson's name

### Requirement: End a substitution

The sales manager SHALL end a substitution at any time before its last day has passed. The record MUST be kept, and the access MUST stop on the substitute's next request.

#### Scenario: End a substitution in force

- **WHEN** the sales manager ends a substitution in force
- **THEN** the system responds 204 and the substitute no longer sees the covered clients on the next request

#### Scenario: Unknown substitution

- **WHEN** the id does not match a substitution
- **THEN** the system responds 404

#### Scenario: Already finished

- **WHEN** the substitution was already ended, or its last day is before today
- **THEN** the system responds 409 with the code `SUBSTITUICAO_ENCERRADA`

### Requirement: Access during the substitution

From the first to the last day, both included, in America/Recife, the substitute SHALL see and serve the clients of the covered salesperson in the client search, the client profile, the order list, opening, reading, changing, and sending orders, the churn-risk list, and the contact record. Outside those days, after the substitution is ended, or when the covered user is no longer an active salesperson with a code, the substitute MUST NOT. Coverage MUST NOT be passed on: a substitute covers only the salespeople named for them. A salesperson still MUST NOT filter lists by salesperson.

#### Scenario: Day before and day after

- **WHEN** the substitute looks for a covered client on the day before the first day or the day after the last day
- **THEN** the client is not listed, its profile answers 404, and its orders and risks are not accessible

#### Scenario: First and last day

- **WHEN** the substitute looks for a covered client on the first or the last day
- **THEN** the client is listed and the profile, orders, and risk of that client are accessible

#### Scenario: Chain of substitutions

- **WHEN** Juliana covers Patrícia and Patrícia covers a third salesperson
- **THEN** Juliana does not see the third salesperson's clients

#### Scenario: Salesperson filter

- **WHEN** a substitute filters the order list or the churn-risk list by salesperson
- **THEN** the system responds 403

### Requirement: Orders opened by the substitute

An order the substitute opens for a covered client SHALL belong to the substitute, while the client stays in the covered salesperson's portfolio. Its visibility SHALL follow the client's portfolio.

#### Scenario: Draft opened by the substitute

- **WHEN** the substitute opens a draft for a covered client
- **THEN** the order's creator is the substitute and the order's salesperson is the covered salesperson

#### Scenario: After the substitution

- **WHEN** the substitution is over and the substitute lists orders
- **THEN** the orders of the covered client are not listed, and the covered salesperson still sees them
