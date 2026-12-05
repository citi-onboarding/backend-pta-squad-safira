## Why

FRONT-05 needs a stable API contract before BACK-08 can deliver ERP submission. Publishing the submission contract in Part 1 allows frontend work to proceed independently.

## What Changes

- Publish the order submission request, success response, and stable error codes.
- Document the existing item-edit conflict for orders in ENVIANDO or ERRO_DE_ENVIO.
- Split contract delivery from route execution and ERP integration.

## Capabilities

### New Capabilities

- `order-submission`: submit or reconcile an order with the ERP and expose the outcome to the portal.

### Modified Capabilities

None. The existing order-assembly status guard is documented explicitly.

## Impact

Part 1 impacts the orders schemas, OpenAPI registry and generated contract, and contract tests. Part 2 adds authenticated execution, credit checks, reconciliation, retries, and status transitions. Part 1 requires no database migration or ERP credentials and adds no runtime route or logging.
