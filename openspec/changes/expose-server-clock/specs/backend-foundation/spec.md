## ADDED Requirements

### Requirement: Server clock for browser clients

The service SHALL let browser clients of an allowed origin read the `Date` header of every response, so they can compare their clock with the server's. It MUST NOT expose any other response header for this purpose.

#### Scenario: Allowed origin reads the server's clock

- **WHEN** a client from an allowed origin requests `GET /health/live`
- **THEN** the response carries a `Date` header and `Access-Control-Expose-Headers: Date`
