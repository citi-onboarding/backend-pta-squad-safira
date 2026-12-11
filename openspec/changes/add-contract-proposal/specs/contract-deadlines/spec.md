## MODIFIED Requirements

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
| `documentoId`                                | No       | UUID of a contract document awaiting confirmation                    |

The API MUST reject invalid inputs and undeclared fields, including `dataLimiteAviso` and `situacao`, with 400. If `inicio` is before `0001-01-01`, the API MUST return a 400 validation problem with an `errors` entry whose `path` is `inicio`. If `fim` precedes `inicio`, the API MUST return a 400 validation problem with an `errors` entry whose `path` is `fim` and with no `codigo` field. The API SHALL calculate and persist `dataLimiteAviso` as the supplied `fim` minus `avisoPrevioDias` calendar days (RN-11, RN-19). If the calculated deadline is before `0001-01-01`, the API MUST return 400. For a contract with an addendum, the submitted term already describes the latest addendum and MUST be used as supplied.

The 409 and 422 Problem Details responses MUST include `codigo`. A duplicate `numero` MUST return 409 with `codigo: "CONTRATO_JA_CADASTRADO"`, including when creates race. A well-formed reference to an absent client MUST return 422 with `codigo: "CLIENTE_NAO_ENCONTRADO"`. A well-formed reference to an absent document MUST return 422 with `codigo: "DOCUMENTO_NAO_ENCONTRADO"`. A document already confirmed MUST return 409 with `codigo: "DOCUMENTO_JA_CONFIRMADO"`, including when two saves of the same document race, even with the same `numero`. A document that is not a `CONTRATO` in `AGUARDANDO_CONFIRMACAO` MUST return 422 with `codigo: "DOCUMENTO_INVALIDO"`. The client of the saved contract MAY differ from the customer the triage identified, because the manager corrects the client during review; the API SHALL NOT compare them. With a valid `documentoId`, the API SHALL store the contract and mark the document `CONFIRMADO`, with the signed-in manager as `confirmadoPorId` and the time as `confirmadoEm`, in the same transaction: when either fails, neither is stored. Successful creation SHALL return 201 with the same fields and formats as the detail response.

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

- **WHEN** a sales manager submits a valid contract with the `documentoId` of a contract awaiting confirmation, `prazoPagamentoDias: 30`, and `volumeMinimoCentavos: 5000`
- **THEN** the response is 201 with those three values preserved

#### Scenario: Saving from the triage confirms the document

- **WHEN** a sales manager saves a reviewed contract with the `documentoId` of a contract triage awaiting confirmation
- **THEN** the response is 201, and the document is `CONFIRMADO` with that manager as `confirmadoPorId` and a `confirmadoEm` time

#### Scenario: Manager corrects the triage's client

- **WHEN** a sales manager saves a reviewed contract with the `documentoId` of a triage that identified another customer, and a `clienteId` chosen during review
- **THEN** the response is 201 with the chosen client, and the document is `CONFIRMADO`

#### Scenario: Document saved twice

- **WHEN** a sales manager saves a second contract with the same `documentoId` after the first save
- **THEN** the response is 409 in Problem Details format with `codigo: "DOCUMENTO_JA_CONFIRMADO"`, and no second contract is stored

#### Scenario: Same form submitted twice at once

- **WHEN** two saves with the same `documentoId` and the same `numero` arrive at the same time
- **THEN** one returns 201 and the other 409 with `codigo: "DOCUMENTO_JA_CONFIRMADO"`, and only one contract is stored

#### Scenario: Document of another type or state

- **WHEN** a sales manager submits the `documentoId` of an order document, or of a contract document that was discarded or could not be read
- **THEN** the response is 422 in Problem Details format with `codigo: "DOCUMENTO_INVALIDO"`, and no contract is stored

#### Scenario: Contract fails after the document checks

- **WHEN** a sales manager saves a contract with a valid `documentoId` and a `numero` that is already stored
- **THEN** the response is 409 with `codigo: "CONTRATO_JA_CADASTRADO"`, and the document stays `AGUARDANDO_CONFIRMACAO`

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
