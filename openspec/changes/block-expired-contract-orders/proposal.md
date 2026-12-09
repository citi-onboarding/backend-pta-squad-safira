## Why

S3T15 records the customer's answer to question 4: salespeople can prepare an order after contract expiry, but submission requires a registered renewal. Consumers need a documented date and refusal code before the backend starts enforcing this decision.

## What Changes

- Publish a required nullable date, `contratoVencidoEm`, on the customer profile and on the customer in an order detail.
- **BREAKING**: document a new business refusal on order submission, HTTP 422 with code `CONTRATO_VENCIDO` and the expiry date. Use the standard English detail and let clients select localized text by code.
- Describe submission precedence, draft editing, recovery after renewal and the existing reconciliation exception.

## Capabilities

### New Capabilities

- `expired-contract-orders`: customer-level expiry exposed with orders and enforced at submission.

### Modified Capabilities

- `customer-profile`: expose the same date within the existing portfolio boundary.

## Impact

The contract PR covers backend Zod schemas, OpenAPI registration, examples, the generated API document and contract tests. Coordinate deployment with strict response consumers. Runtime enforcement, the web notices and the requested seed move belong to subsequent implementation work. This contract requires no database migration, role change, new logging or ERP API change.
