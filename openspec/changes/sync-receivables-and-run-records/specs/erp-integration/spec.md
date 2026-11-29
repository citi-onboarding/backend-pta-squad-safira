## ADDED Requirements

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
