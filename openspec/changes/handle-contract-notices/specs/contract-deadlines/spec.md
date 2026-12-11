## MODIFIED Requirements

### Requirement: Manager-only contract access

`GET /contratos`, `GET /contratos/:id`, `POST /contratos`, and `POST /contratos/:id/aviso-tratado` SHALL require an authenticated session and the `GERENTE` role (PRD 4.2). Requests without a session MUST receive 401. Authenticated users with any other role MUST receive 403. The contract routes SHALL use the API's RFC 9457 Problem Details format (`application/problem+json`) for errors.

#### Scenario: Sales manager accesses the contract API

- **WHEN** a user with a `GERENTE` session lists contracts, reads an existing contract, submits a valid new contract, or marks an `AVISAR` notice as handled
- **THEN** each GET returns 200, the contract POST returns 201, and the notice POST returns 200

#### Scenario: Request without a session

- **WHEN** a request without a session calls any of the four contract operations
- **THEN** the response is 401 in Problem Details format

#### Scenario: Salesperson is forbidden

- **WHEN** a user with a `VENDEDOR` session calls any of the four contract operations
- **THEN** the response is 403 in Problem Details format

#### Scenario: Finance user is forbidden

- **WHEN** a user with a `FINANCEIRO` session calls any of the four contract operations
- **THEN** the response is 403 in Problem Details format

#### Scenario: Administrator is forbidden

- **WHEN** a user with an `ADMINISTRADOR` session calls any of the four contract operations
- **THEN** the response is 403 in Problem Details format

### Requirement: Contract list, filters, and unfiltered summary

`GET /contratos` SHALL return 200 with `{ contratos, resumo }`. Each item SHALL contain `id`, `numero`, `cliente: { id, codigoErp, razaoSocial }`, `inicio`, `fim`, `avisoPrevioDias`, `renovacaoAutomatica`, `temAditivo`, `dataLimiteAviso`, `situacao`, `diasAteDataLimite`, `avisoTratadoEm`, and `avisoTratadoPorNome`.

The query MUST accept only optional `situacao` (one of the four notice statuses) and optional `clienteId` (UUID). An invalid value or unknown parameter MUST return 400. The list SHALL include every matching contract without server pagination, ordered by ascending `dataLimiteAviso` and then ascending `numero`. The response SHALL count all contracts regardless of filters in `resumo: { emDia, avisar, prazoDeAvisoVencido, vencido }`. The list, detail, and create responses MUST serialize `inicio`, `fim`, and `dataLimiteAviso` as `YYYY-MM-DD` and MUST serialize `avisoTratadoEm` as a full ISO date-time. `avisoTratadoEm` and `avisoTratadoPorNome` SHALL be the time the notice was handled and the name of the manager who handled it, and both SHALL be null while the notice is not handled.

#### Scenario: Full list and response fields

- **WHEN** a sales manager lists 26 stored contracts without query parameters
- **THEN** the response contains all 26 items with the listed fields and calendar-date strings, `avisoTratadoEm: null` and `avisoTratadoPorNome: null` for every unhandled notice, and no pagination metadata

#### Scenario: Earlier deadlines and number tie break

- **WHEN** `CT-EX-01` has a later deadline and `CT-EX-03` and `CT-EX-02` share an earlier deadline
- **THEN** the response lists `CT-EX-02`, `CT-EX-03`, and `CT-EX-01` in that order

#### Scenario: Filter by current status

- **WHEN** a sales manager requests `situacao=AVISAR`
- **THEN** `contratos` contains only contracts currently classified as `AVISAR`

#### Scenario: Filter by client

- **WHEN** the seed has run in a fresh development database and a sales manager supplies the UUID of `C9006` as `clienteId` on the same Recife date
- **THEN** `contratos` contains exactly one contract, belonging to `C9006` and classified as `VENCIDO`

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

#### Scenario: Handled notice in the list

- **WHEN** Fernanda Cavalcanti marked the notice of `CT-SEED-02` as handled at `2026-12-10T13:00:00Z` and a sales manager lists contracts
- **THEN** the item of `CT-SEED-02` has `avisoTratadoEm: "2026-12-10T13:00:00.000Z"` and `avisoTratadoPorNome: "Fernanda Cavalcanti"`, and its `situacao` is unchanged

### Requirement: Contract detail

`GET /contratos/:id` SHALL return 200 with the contract's list item fields, including `temAditivo`, and the additional fields `prazoPagamentoDias`, `volumeMinimoCentavos`, `arquivo`, `documentoId`, and `criadoEm`. The response SHALL serialize `criadoEm` as a full ISO date-time. Absent `prazoPagamentoDias`, `volumeMinimoCentavos`, and `documentoId` values SHALL appear as `null`. A malformed UUID MUST produce 400. A well-formed UUID without a contract MUST produce 404.

#### Scenario: Existing contract

- **WHEN** a sales manager requests an existing contract by its UUID
- **THEN** the response is 200 with all list and detail fields, a full ISO date-time for `criadoEm`, and `avisoTratadoEm` and `avisoTratadoPorNome` as in the list

#### Scenario: Malformed contract identifier

- **WHEN** a sales manager requests `GET /contratos/not-a-uuid`
- **THEN** the response is 400 in Problem Details format

#### Scenario: Missing contract identifier

- **WHEN** a sales manager requests a valid UUID that identifies no stored contract
- **THEN** the response is 404 in Problem Details format

### Requirement: Published contract for frontend consumers

The OpenAPI document SHALL publish the two `/contratos` operations, `GET /contratos/{id}`, and `POST /contratos/{id}/aviso-tratado` with their request schemas, response schemas, status codes, and schema-valid examples. The 409 and 422 responses for `POST /contratos` SHALL use the `ContractCreateProblem` schema, and the 409 response for `POST /contratos/{id}/aviso-tratado` SHALL use the `ContractNoticeProblem` schema, whose `codigo` is `CONTRATO_SEM_AVISO` or `AVISO_JA_TRATADO`.

#### Scenario: Generated list, detail, and create definitions

- **WHEN** a consumer reads the generated contract in `openapi.json`
- **THEN** it describes list (200, 400, 401, 403), detail (200, 400, 401, 403, 404), and create (201, 400, 401, 403, 409, 422) with their parameters, request body where applicable, and response schemas, including `ContractCreateProblem` for both create errors 409 and 422

#### Scenario: Published examples match the runtime contract

- **WHEN** the documented request and response examples are checked against their corresponding runtime schemas
- **THEN** every published example validates and the 201 payload uses the detail response schema

#### Scenario: POST validation in the published schema

- **WHEN** a consumer reads the `CreateContract` schema in `openapi.json`
- **THEN** the schema publishes the numeric bounds and filename restriction, and the description of `fim` states that it must be on or after `inicio` and yield a notice deadline on or after `0001-01-01`

#### Scenario: Generated notice handling definition

- **WHEN** a consumer reads the generated contract in `openapi.json`
- **THEN** it describes `POST /contratos/{id}/aviso-tratado` with an optional empty JSON request body, and with 200, 400, 401, 403, 404, and 409, the 200 response using the detail schema and the 409 response using `ContractNoticeProblem`

### Requirement: Representative contracts in the development seed

The seed SHALL write four synthetic contracts numbered `CT-SEED-01` through `CT-SEED-04` associated with the existing seeded clients `C9006` and `C9002`. Dates SHALL be relative to the Recife calendar date of each seed run and produce one contract in each notice status on that date. The `VENCIDO` contract SHALL be the only contract for `C9006` so S3T15 can show the expired-contract notice for that active client. The `EM_DIA`, `AVISAR`, and `PRAZO_DE_AVISO_VENCIDO` contracts SHALL belong to `C9002`. Repeated runs MUST preserve a single row per seed number, refresh dates, and leave every seed notice unhandled, so the `AVISAR` and `PRAZO_DE_AVISO_VENCIDO` contracts are notices again after each run.

#### Scenario: A manager lists the seeded examples

- **WHEN** the seed has run in a fresh development database and a sales manager lists contracts on the same Recife date
- **THEN** the four seed contracts appear in ascending notice deadline order, with one in each status and a count of one in each `resumo` field

#### Scenario: Seed contracts are assigned to the expected clients

- **WHEN** the seed has run in a fresh development database and a sales manager lists contracts on the same Recife date
- **THEN** the only contract for `C9006` is the `VENCIDO` fixture and the three contracts for `C9002` have statuses `EM_DIA`, `AVISAR`, and `PRAZO_DE_AVISO_VENCIDO`

#### Scenario: Rerun the seed on a later business date

- **WHEN** the seed is rerun on another Recife calendar date
- **THEN** the same four contract numbers remain unique and their dates again produce one contract in each status on the new run date

#### Scenario: Rerun after a seed notice was handled

- **WHEN** a manager marked the notice of `CT-SEED-02` as handled and the seed runs again
- **THEN** `CT-SEED-02` has `avisoTratadoEm: null` and `avisoTratadoPorNome: null`

## ADDED Requirements

### Requirement: Mark a contract notice as handled

`POST /contratos/:id/aviso-tratado` SHALL accept no body, or an empty JSON object, and SHALL store the signed-in manager and the current time as who handled the notice and when, then return 200 with the contract detail. Only a contract whose current `situacao` is `AVISAR` or `PRAZO_DE_AVISO_VENCIDO` has a notice to handle. A malformed UUID, a JSON body with any field, or a body in another media type MUST return 400. A well-formed UUID without a contract MUST return 404. A notice already handled MUST return 409 with `codigo: "AVISO_JA_TRATADO"`, including when two requests race, and the first handler and time MUST be preserved. A contract in `EM_DIA` or `VENCIDO` whose notice is not handled MUST return 409 with `codigo: "CONTRATO_SEM_AVISO"`. Handling a notice MUST NOT change the contract's `situacao` or `diasAteDataLimite`.

#### Scenario: Handle an AVISAR notice

- **WHEN** a sales manager marks the notice of an `AVISAR` contract as handled
- **THEN** the response is 200 with the contract detail, `avisoTratadoEm` is the request time, `avisoTratadoPorNome` is that manager's name, and `situacao` is still `AVISAR`

#### Scenario: Handle a notice whose deadline passed

- **WHEN** a sales manager marks the notice of a `PRAZO_DE_AVISO_VENCIDO` contract as handled
- **THEN** the response is 200 and the contract is no longer among the notices to handle

#### Scenario: Notice already handled

- **WHEN** a sales manager marks a notice that another manager already handled
- **THEN** the response is 409 in Problem Details format with `codigo: "AVISO_JA_TRATADO"`, and the contract keeps the first manager and time

#### Scenario: Two managers handle the same notice at once

- **WHEN** two requests concurrently mark the same unhandled notice
- **THEN** one returns 200, the other returns 409 with `codigo: "AVISO_JA_TRATADO"`, and the contract keeps the manager of the request that returned 200

#### Scenario: Contract without a notice

- **WHEN** a sales manager marks an `EM_DIA` or a `VENCIDO` contract as handled
- **THEN** the response is 409 in Problem Details format with `codigo: "CONTRATO_SEM_AVISO"`, and nothing is stored

#### Scenario: Unknown or malformed contract

- **WHEN** a sales manager marks `not-a-uuid`, or a valid UUID that identifies no contract
- **THEN** the response is 400 or 404 respectively, in Problem Details format

#### Scenario: Body with a field

- **WHEN** a sales manager sends `{ "avisoTratadoEm": "2026-01-01T00:00:00Z" }` to mark a notice
- **THEN** the response is 400 in Problem Details format and nothing is stored

#### Scenario: Body that is not JSON

- **WHEN** a sales manager sends `avisoTratadoEm=2026-01-01` as `application/x-www-form-urlencoded` to mark a notice
- **THEN** the response is 400 in Problem Details format and nothing is stored
