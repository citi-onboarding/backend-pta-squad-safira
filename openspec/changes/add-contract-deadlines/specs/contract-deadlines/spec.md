## Purpose

Lets the sales manager save reviewed supply contracts and see their current notice deadlines and status for the contract list and sales dashboard (US-020, US-021).

## ADDED Requirements

### Requirement: Manager-only contract access

`GET /contratos`, `GET /contratos/:id`, and `POST /contratos` SHALL require an authenticated session and the `GERENTE` role (PRD 4.2). Requests without a session MUST receive 401. Authenticated users with any other role MUST receive 403. The contract routes SHALL use the API's RFC 9457 Problem Details format (`application/problem+json`) for errors.

#### Scenario: Sales manager accesses the contract API

- **WHEN** a user with a `GERENTE` session lists contracts, reads an existing contract, or submits a valid new contract
- **THEN** each GET returns 200 and the POST returns 201

#### Scenario: Request without a session

- **WHEN** a request without a session calls any of the three contract operations
- **THEN** the response is 401 in Problem Details format

#### Scenario: Salesperson is forbidden

- **WHEN** a user with a `VENDEDOR` session calls any of the three contract operations
- **THEN** the response is 403 in Problem Details format

#### Scenario: Finance user is forbidden

- **WHEN** a user with a `FINANCEIRO` session calls any of the three contract operations
- **THEN** the response is 403 in Problem Details format

#### Scenario: Administrator is forbidden

- **WHEN** a user with an `ADMINISTRADOR` session calls any of the three contract operations
- **THEN** the response is 403 in Problem Details format

### Requirement: Notice status and signed days until the deadline

Each returned contract SHALL carry its current `situacao` and the signed calendar-day difference from today to `dataLimiteAviso` as `diasAteDataLimite`. Today SHALL be the calendar date in `America/Recife`. The API SHALL derive status each time it returns a contract, from the following rules in order.

1. `VENCIDO` when `fim` is before today.
2. `PRAZO_DE_AVISO_VENCIDO` when `dataLimiteAviso` is before today and `fim` is today or later.
3. `AVISAR` when `fim` is today or later and the deadline is today or within the contract's `antecedenciaAvisoDias` calendar days.
4. `EM_DIA` otherwise.

The value of `renovacaoAutomatica` MUST have no effect on status or the day count.

`antecedenciaAvisoDias` SHALL be 30 by default; the sales team MAY set a longer lead time per contract when creating it, never a shorter one, so a value below 30 or above 3650 MUST be rejected with 400 (question 19, answered by DistriLux on 2026-12-08). Each returned contract SHALL carry its `antecedenciaAvisoDias`.

#### Scenario: Contract with a longer lead time

- **WHEN** an in-force contract with `antecedenciaAvisoDias` 60 is returned 45 calendar days before its notice deadline
- **THEN** `situacao` is `AVISAR` and `diasAteDataLimite` is 45

#### Scenario: Contract created without a lead time

- **WHEN** a contract is created without `antecedenciaAvisoDias`
- **THEN** it is stored and returned with `antecedenciaAvisoDias` 30

#### Scenario: Lead time shorter than the default

- **WHEN** a contract is created with `antecedenciaAvisoDias` 29
- **THEN** the response is 400 and nothing is stored

#### Scenario: Deadline more than 30 days away

- **WHEN** an in-force contract is returned 60 calendar days before its notice deadline
- **THEN** `situacao` is `EM_DIA` and `diasAteDataLimite` is 60

#### Scenario: Deadline inside the notice window

- **WHEN** an in-force contract is returned 10 calendar days before its notice deadline
- **THEN** `situacao` is `AVISAR` and `diasAteDataLimite` is 10

#### Scenario: Notice deadline passed during the term

- **WHEN** a contract is returned five days after its notice deadline and before its term ends
- **THEN** `situacao` is `PRAZO_DE_AVISO_VENCIDO` and `diasAteDataLimite` is -5

#### Scenario: Term expiration takes precedence

- **WHEN** a contract is returned ten days after its term ended and 40 days after its notice deadline
- **THEN** `situacao` is `VENCIDO` and `diasAteDataLimite` is -40

#### Scenario: Exactly 30 days before the notice deadline

- **WHEN** an in-force contract is returned 30 calendar days before its notice deadline
- **THEN** `situacao` is `AVISAR` and `diasAteDataLimite` is 30

#### Scenario: Exactly 31 days before the notice deadline

- **WHEN** an in-force contract is returned 31 calendar days before its notice deadline
- **THEN** `situacao` is `EM_DIA` and `diasAteDataLimite` is 31

#### Scenario: On the notice deadline

- **WHEN** a contract whose term is still in effect is returned on its notice deadline
- **THEN** `situacao` is `AVISAR` and `diasAteDataLimite` is 0

#### Scenario: Notice window opens before the term starts

- **WHEN** a contract starts in 20 days, ends in 40 days, and its notice deadline is in 10 days
- **THEN** `situacao` is `AVISAR` and `diasAteDataLimite` is 10

#### Scenario: Day after the notice deadline

- **WHEN** an unchanged contract is read again the day after its notice deadline while its term continues
- **THEN** `situacao` is `PRAZO_DE_AVISO_VENCIDO` and `diasAteDataLimite` is -1

#### Scenario: On the last day of the term

- **WHEN** a contract is returned on its `fim` date and its notice deadline has already passed
- **THEN** its term is still in effect and `situacao` is `PRAZO_DE_AVISO_VENCIDO`

#### Scenario: Day after the last day of the term

- **WHEN** a contract is returned on the day after its `fim` date
- **THEN** `situacao` is `VENCIDO`

#### Scenario: UTC and Recife are on different calendar dates

- **WHEN** an in-force contract with notice deadline `2026-12-04` is returned at `2026-12-05T02:30:00Z`
- **THEN** today is `2026-12-04` in Recife, `situacao` is `AVISAR`, and `diasAteDataLimite` is 0

#### Scenario: Notice deadline from the triage spike

- **WHEN** today in Recife is `2026-12-05` and an in-force contract is returned with the example deadline `2026-11-24`
- **THEN** `situacao` is `PRAZO_DE_AVISO_VENCIDO` and `diasAteDataLimite` is -11

#### Scenario: Automatic renewal has no effect

- **WHEN** two contracts with the same `fim` and `dataLimiteAviso` are returned on the same day with opposite values of `renovacaoAutomatica`
- **THEN** the two contracts have the same `situacao` and `diasAteDataLimite`

### Requirement: Contract list, filters, and unfiltered summary

`GET /contratos` SHALL return 200 with `{ contratos, resumo }`. Each item SHALL contain `id`, `numero`, `cliente: { id, codigoErp, razaoSocial }`, `inicio`, `fim`, `avisoPrevioDias`, `renovacaoAutomatica`, `temAditivo`, `dataLimiteAviso`, `situacao`, `diasAteDataLimite`, and `avisoTratadoEm`.

The query MUST accept only optional `situacao` (one of the four notice statuses) and optional `clienteId` (UUID). An invalid value or unknown parameter MUST return 400. The list SHALL include every matching contract without server pagination, ordered by ascending `dataLimiteAviso` and then ascending `numero`. The response SHALL count all contracts regardless of filters in `resumo: { emDia, avisar, prazoDeAvisoVencido, vencido }`. The list, detail, and create responses MUST serialize `inicio`, `fim`, and `dataLimiteAviso` as `YYYY-MM-DD` and MUST return `avisoTratadoEm: null` until BACK-12.

#### Scenario: Full list and response fields

- **WHEN** a sales manager lists 26 stored contracts without query parameters
- **THEN** the response contains all 26 items with the listed fields and calendar-date strings, `avisoTratadoEm: null`, and no pagination metadata

#### Scenario: Earlier deadlines and number tie break

- **WHEN** `CT-EX-01` has a later deadline and `CT-EX-03` and `CT-EX-02` share an earlier deadline
- **THEN** the response lists `CT-EX-02`, `CT-EX-03`, and `CT-EX-01` in that order

#### Scenario: Filter by current status

- **WHEN** a sales manager requests `situacao=AVISAR`
- **THEN** `contratos` contains only contracts currently classified as `AVISAR`

#### Scenario: Filter by client

- **WHEN** the seed has run in a fresh development database and a sales manager supplies the UUID of `C9001` as `clienteId` on the same Recife date
- **THEN** `contratos` contains exactly one contract, belonging to `C9001` and classified as `VENCIDO`

#### Scenario: Combine filters without affecting the summary

- **WHEN** the seed has run in a fresh development database and a sales manager filters by `AVISAR` and the UUID of `C9002` on the same Recife date
- **THEN** the list contains exactly one contract, classified as `AVISAR` and belonging to `C9002`, and `resumo` is `{ emDia: 1, avisar: 1, prazoDeAvisoVencido: 1, vencido: 1 }`

#### Scenario: Filters match no contracts

- **WHEN** a sales manager filters by a valid client UUID with no contracts and contracts exist for another client
- **THEN** the response is 200 with `contratos: []` and `resumo` still counts the other client's contracts

#### Scenario: No stored contracts

- **WHEN** a sales manager lists contracts in an empty registry
- **THEN** the response is 200 with `contratos: []` and zero in every `resumo` field

#### Scenario: Invalid status filter

- **WHEN** a sales manager supplies an empty `situacao` or a value outside the four statuses
- **THEN** the response is 400 in Problem Details format

#### Scenario: Invalid client filter

- **WHEN** a sales manager supplies an empty `clienteId` or a non-UUID value
- **THEN** the response is 400 in Problem Details format

#### Scenario: Unknown query parameter

- **WHEN** a sales manager supplies an unsupported parameter such as `page`
- **THEN** the response is 400 in Problem Details format

### Requirement: Contract detail

`GET /contratos/:id` SHALL return 200 with the contract's list item fields, including `temAditivo`, and the additional fields `prazoPagamentoDias`, `volumeMinimoCentavos`, `arquivo`, `documentoId`, and `criadoEm`. The response SHALL serialize `criadoEm` as a full ISO date-time. Absent `prazoPagamentoDias`, `volumeMinimoCentavos`, and `documentoId` values SHALL appear as `null`. A malformed UUID MUST produce 400. A well-formed UUID without a contract MUST produce 404.

#### Scenario: Existing contract

- **WHEN** a sales manager requests an existing contract by its UUID
- **THEN** the response is 200 with all list and detail fields, a full ISO date-time for `criadoEm`, and `avisoTratadoEm: null`

#### Scenario: Malformed contract identifier

- **WHEN** a sales manager requests `GET /contratos/not-a-uuid`
- **THEN** the response is 400 in Problem Details format

#### Scenario: Missing contract identifier

- **WHEN** a sales manager requests a valid UUID that identifies no stored contract
- **THEN** the response is 404 in Problem Details format

### Requirement: Save a reviewed contract

`POST /contratos` SHALL accept a strict JSON object with these fields.

| Field                                        | Required | Accepted value                                                       |
| -------------------------------------------- | -------- | -------------------------------------------------------------------- |
| `numero`                                     | Yes      | Nonempty string without leading or trailing whitespace               |
| `clienteId`                                  | Yes      | UUID of an existing client                                           |
| `inicio`, `fim`                              | Yes      | Real calendar dates as `YYYY-MM-DD`, with `fim` on or after `inicio` |
| `avisoPrevioDias`                            | Yes      | Integer from 0 through 3650                                          |
| `renovacaoAutomatica`, `temAditivo`          | Yes      | JSON booleans                                                        |
| `prazoPagamentoDias`, `volumeMinimoCentavos` | No       | Integers from 0 through 2147483647                                   |
| `arquivo`                                    | Yes      | Nonempty PDF filename without slash or backslash characters          |
| `documentoId`                                | No       | UUID of an existing document                                         |

The API MUST reject invalid inputs and undeclared fields, including `dataLimiteAviso` and `situacao`, with 400. If `inicio` is before `0001-01-01`, the API MUST return a 400 validation problem with an `errors` entry whose `path` is `inicio`. If `fim` precedes `inicio`, the API MUST return a 400 validation problem with an `errors` entry whose `path` is `fim` and with no `codigo` field. The API SHALL calculate and persist `dataLimiteAviso` as the supplied `fim` minus `avisoPrevioDias` calendar days (RN-11, RN-19). If the calculated deadline is before `0001-01-01`, the API MUST return 400. For a contract with an addendum, the submitted term already describes the latest addendum and MUST be used as supplied.

The 409 and 422 Problem Details responses MUST include `codigo`. A duplicate `numero` MUST return 409 with `codigo: "CONTRATO_JA_CADASTRADO"`, including when creates race. A well-formed reference to an absent client MUST return 422 with `codigo: "CLIENTE_NAO_ENCONTRADO"`. A well-formed reference to an absent document MUST return 422 with `codigo: "DOCUMENTO_NAO_ENCONTRADO"`. Successful creation SHALL return 201 with the same fields and formats as the detail response.

#### Scenario: Save, list, and read a reviewed contract

- **WHEN** a sales manager submits a valid contract with `fim: "2027-01-14"` and `avisoPrevioDias: 30`, then lists contracts and reads the new UUID
- **THEN** the POST returns 201 with the complete detail and `dataLimiteAviso: "2026-12-15"`, the list includes the same saved UUID and deadline, and the GET by ID returns the saved detail

#### Scenario: Saved deadline matches triage

- **WHEN** the triage spike evaluates a case with a term ending on `2026-11-30` and a 30-day notice period and a sales manager saves a reviewed contract with those inputs
- **THEN** both the spike and the contract API report the deadline as `2026-10-31`

#### Scenario: Optional fields omitted

- **WHEN** a sales manager saves a valid contract without `prazoPagamentoDias`, `volumeMinimoCentavos`, or `documentoId`
- **THEN** the response is 201 with those fields set to `null`

#### Scenario: Existing document and optional values supplied

- **WHEN** a sales manager submits a valid contract with an existing `documentoId`, `prazoPagamentoDias: 30`, and `volumeMinimoCentavos: 5000`
- **THEN** the response is 201 with those three values preserved

#### Scenario: Equal start and end with zero-day notice

- **WHEN** a sales manager submits a valid contract with `inicio` equal to `fim`, a zero-day notice period, and zero for both optional numeric fields
- **THEN** the response is 201, with `dataLimiteAviso` equal to `fim` and both optional numeric values equal to zero

#### Scenario: Earliest notice deadline

- **WHEN** a sales manager submits an otherwise valid contract with `inicio: "0001-01-01"`, `fim: "0001-01-02"`, and `avisoPrevioDias: 1`
- **THEN** the response is 201 with `dataLimiteAviso: "0001-01-01"`

#### Scenario: Start before the earliest allowed date

- **WHEN** a sales manager submits an otherwise valid contract with `inicio` before `0001-01-01`, such as `0000-12-31`
- **THEN** the response is 400 in Problem Details format and `errors` contains an entry with `path: "inicio"`

#### Scenario: Notice deadline before the earliest allowed date

- **WHEN** a sales manager submits an otherwise valid contract with `inicio` and `fim` both set to `0001-01-01` and `avisoPrevioDias: 1`
- **THEN** the response is 400 in Problem Details format

#### Scenario: End before start

- **WHEN** a sales manager submits an otherwise valid contract with `fim` before `inicio`
- **THEN** the response is 400 in Problem Details format, `errors` contains an entry with `path: "fim"`, and `codigo` is absent

#### Scenario: Invalid term date

- **WHEN** a sales manager supplies an impossible date such as `2026-02-30` or a value outside `YYYY-MM-DD` for either term date
- **THEN** the response is 400 in Problem Details format

#### Scenario: Invalid contract number format

- **WHEN** a sales manager submits an empty `numero` or one with leading or trailing whitespace
- **THEN** the response is 400 in Problem Details format

#### Scenario: Invalid numeric fields

- **WHEN** a sales manager supplies a negative, fractional, or string value for `avisoPrevioDias`, `prazoPagamentoDias`, or `volumeMinimoCentavos`
- **THEN** the response is 400 in Problem Details format

#### Scenario: Maximum notice period

- **WHEN** a sales manager submits an otherwise valid contract with `fim: "2027-01-14"` and `avisoPrevioDias: 3650`
- **THEN** the response is 201 with `avisoPrevioDias: 3650`

#### Scenario: Notice period above its maximum

- **WHEN** a sales manager submits an otherwise valid contract with `avisoPrevioDias: 3651`
- **THEN** the response is 400 in Problem Details format

#### Scenario: Maximum payment term and minimum volume

- **WHEN** a sales manager submits an otherwise valid contract with `2147483647` in both `prazoPagamentoDias` and `volumeMinimoCentavos`
- **THEN** the response is 201 with both values preserved

#### Scenario: Payment term or minimum volume above its maximum

- **WHEN** a sales manager submits an otherwise valid contract with `2147483648` in either `prazoPagamentoDias` or `volumeMinimoCentavos`
- **THEN** the response is 400 in Problem Details format

#### Scenario: Missing or invalid boolean fields

- **WHEN** a sales manager omits `temAditivo` or `renovacaoAutomatica`, or supplies a non-boolean value for either field
- **THEN** the response is 400 in Problem Details format

#### Scenario: Invalid filename

- **WHEN** a sales manager supplies an empty `arquivo` or a value of a type other than string
- **THEN** the response is 400 in Problem Details format

#### Scenario: Filename contains a path separator

- **WHEN** a sales manager supplies a path such as `folder/CT-EX-01.pdf` or `folder\CT-EX-01.pdf` in `arquivo`
- **THEN** the response is 400 in Problem Details format

#### Scenario: Malformed reference identifier

- **WHEN** a sales manager supplies a non-UUID `clienteId` or `documentoId`
- **THEN** the response is 400 in Problem Details format

#### Scenario: Client-supplied notice deadline

- **WHEN** a sales manager includes `dataLimiteAviso` in the POST body
- **THEN** the response is 400 in Problem Details format

#### Scenario: Client-supplied status

- **WHEN** a sales manager includes `situacao` in the POST body
- **THEN** the response is 400 in Problem Details format

#### Scenario: Unexpected POST field

- **WHEN** a sales manager adds any other undeclared field to the POST body
- **THEN** the response is 400 in Problem Details format

#### Scenario: Missing client reference

- **WHEN** a sales manager submits a well-formed `clienteId` that identifies no client
- **THEN** the response is 422 in Problem Details format with `codigo: "CLIENTE_NAO_ENCONTRADO"`

#### Scenario: Missing document reference

- **WHEN** a sales manager submits a well-formed `documentoId` that identifies no document
- **THEN** the response is 422 in Problem Details format with `codigo: "DOCUMENTO_NAO_ENCONTRADO"`

#### Scenario: Contract has an addendum

- **WHEN** a sales manager submits `temAditivo: true` with the latest addendum's reviewed `inicio` and `fim`
- **THEN** the response is 201 with those dates and the deadline calculated from the supplied `fim` and `avisoPrevioDias`

#### Scenario: Duplicate contract number

- **WHEN** a sales manager submits a valid contract with a `numero` that is already stored
- **THEN** the response is 409 in Problem Details format with `codigo: "CONTRATO_JA_CADASTRADO"` and the existing contract is preserved

#### Scenario: Concurrent requests for the same new number

- **WHEN** two otherwise valid requests concurrently submit the same unused `numero`
- **THEN** one returns 201, the other returns 409 in Problem Details format with `codigo: "CONTRATO_JA_CADASTRADO"`, and only one contract is stored for that number

### Requirement: Published contract for frontend consumers

The OpenAPI document SHALL publish the two `/contratos` operations and `GET /contratos/{id}` with their request schemas, response schemas, status codes, and schema-valid examples. The 409 and 422 responses for `POST /contratos` SHALL use the `ContractCreateProblem` schema.

#### Scenario: Generated list, detail, and create definitions

- **WHEN** a consumer reads the generated contract in `openapi.json`
- **THEN** it describes list (200, 400, 401, 403), detail (200, 400, 401, 403, 404), and create (201, 400, 401, 403, 409, 422) with their parameters, request body where applicable, and response schemas, including `ContractCreateProblem` for both create errors 409 and 422

#### Scenario: Published examples match the runtime contract

- **WHEN** the documented request and response examples are checked against their corresponding runtime schemas
- **THEN** every published example validates and the 201 payload uses the detail response schema

#### Scenario: POST validation in the published schema

- **WHEN** a consumer reads the `CreateContract` schema in `openapi.json`
- **THEN** the schema publishes the numeric bounds and filename restriction, and the description of `fim` states that it must be on or after `inicio` and yield a notice deadline on or after `0001-01-01`

### Requirement: Representative contracts in the development seed

The seed SHALL write four synthetic contracts numbered `CT-SEED-01` through `CT-SEED-04` associated with the existing seeded clients `C9001` and `C9002`. Dates SHALL be relative to the Recife calendar date of each seed run and produce one contract in each notice status on that date. The `VENCIDO` contract SHALL be the only contract for `C9001` so S3T15 can show the expired-contract notice for that active client. The `EM_DIA`, `AVISAR`, and `PRAZO_DE_AVISO_VENCIDO` contracts SHALL belong to `C9002`. Repeated runs MUST preserve a single row per seed number and refresh dates.

#### Scenario: A manager lists the seeded examples

- **WHEN** the seed has run in a fresh development database and a sales manager lists contracts on the same Recife date
- **THEN** the four seed contracts appear in ascending notice deadline order, with one in each status and a count of one in each `resumo` field

#### Scenario: Seed contracts are assigned to the expected clients

- **WHEN** the seed has run in a fresh development database and a sales manager lists contracts on the same Recife date
- **THEN** the only contract for `C9001` is the `VENCIDO` fixture and the three contracts for `C9002` have statuses `EM_DIA`, `AVISAR`, and `PRAZO_DE_AVISO_VENCIDO`

#### Scenario: Rerun the seed on a later business date

- **WHEN** the seed is rerun on another Recife calendar date
- **THEN** the same four contract numbers remain unique and their dates again produce one contract in each status on the new run date
