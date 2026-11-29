## MODIFIED Requirements

### Requirement: Safe observability

The service SHALL emit structured request logs without request bodies and redact credentials. When a database error is logged, the log line SHALL keep the error type, the database error code when there is one, and where in the code the error happened, and MUST NOT keep the error message or any value of the query that failed.

#### Scenario: Credentials are logged accidentally

- **WHEN** a structured log includes a password, token, authorization header, or cookie
- **THEN** the value is replaced with `[REDACTED]`

#### Scenario: Database error during a search

- **WHEN** a request fails with a database error whose query searched for "11222333000181"
- **THEN** the client receives the generic 500 problem, and the error log line has the error type and code but not "11222333000181" nor the error message

#### Scenario: Error that is not a database error

- **WHEN** a request fails with an error that is not a database error
- **THEN** the error log line keeps the error message, as before
