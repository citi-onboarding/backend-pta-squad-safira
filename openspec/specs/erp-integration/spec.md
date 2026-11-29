# erp-integration Specification

## Purpose

Defines how the portal reacts when the ERP limits or refuses requests: it waits for the usage limit and reports why the ERP was unavailable.

## Requirements

### Requirement: Usage-limit wait notification

A paginated read of clients, products, or receivables SHALL accept an optional notification that is called once for every usage-limit (`429`) wait, before the wait, with the number of seconds it will wait. A read without the notification MUST behave exactly as before: same requests, same waits, same results and failures. The notification MUST NOT be called for waits caused by unavailability (`5xx`, timeouts).

#### Scenario: Wait is notified

- **WHEN** a receivable read with a notification receives `429` with `Retry-After: 2` and then `200`
- **THEN** the notification is called once with 2 seconds, and the read succeeds with the second answer

#### Scenario: Read without a notification

- **WHEN** a client read without a notification receives `429` with `Retry-After: 2` and then `200`
- **THEN** it sends the same requests and returns the same result as before this change

#### Scenario: Unavailability is not notified

- **WHEN** a product read with a notification receives `500` and then `200`
- **THEN** the notification is not called

### Requirement: Cause of an unavailable ERP

An ERP unavailable failure SHALL carry an optional cause that holds no response body and no key:

- `INDISPONIVEL`, with the `5xx` status of the last attempt, when the ERP kept answering `5xx`;
- `SEM_RESPOSTA`, when the last attempt timed out or could not reach the ERP;
- `CHAVE_RECUSADA`, when the ERP answered `401` or `403`;
- `RESPOSTA_INVALIDA`, when the ERP answered with something that is not JSON or does not match the contract.

The portal's HTTP answer MUST stay the same: status `503` with the same Problem Details, with no cause in it. A caller that ignores the cause sees no change.

#### Scenario: ERP keeps answering 5xx

- **WHEN** a client read receives `502` on every attempt
- **THEN** it fails as unavailable with cause `INDISPONIVEL` and ERP status `502`

#### Scenario: No answer

- **WHEN** a read times out, or the ERP cannot be reached, on every attempt
- **THEN** it fails as unavailable with cause `SEM_RESPOSTA`

#### Scenario: Key refused

- **WHEN** the ERP answers a read with `401` or `403`
- **THEN** it fails as unavailable with cause `CHAVE_RECUSADA`

#### Scenario: Invalid answer

- **WHEN** the ERP answers `200` with a body that is not JSON, or with JSON outside the contract
- **THEN** it fails as unavailable with cause `RESPOSTA_INVALIDA`

#### Scenario: Same answer to the portal's caller

- **WHEN** an unavailable failure with any cause reaches the portal's HTTP boundary
- **THEN** the client receives status `503` with the same Problem Details as without a cause
