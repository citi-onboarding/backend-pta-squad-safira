## Why

QA-01 (S3T17) hardens `POST /pedidos/{id}/enviar` before delivery. A failed ERP create without `Retry-After` is repeated at once, so the three attempts can all hit the same short outage; and a submission that loses the lock answers `JA_EM_ENVIO` with `statusPedido: ENVIANDO` even when the saved order is already sent or in another status.

## What Changes

- The wait between ERP create attempts grows as the wait between ERP reads does (RN-15), within the two-minute submission deadline.
- A submission that cannot take or confirm the lock answers by the status actually saved: 200 for a sent order, 409 `ENVIO_NAO_PERMITIDO` for the finance statuses, 409 `JA_EM_ENVIO` for a send in progress, and 500 for an order still in a status that starts a submission.
- Internal refactor with no behavior change: the submission rules that decide who may take the lock move out of the persistence code.

## Capabilities

### New Capabilities

- `order-submission`: adds the pacing of ERP create attempts and the answer of a contended submission. The base requirements of this capability are in the change `submit-orders-to-erp`, not archived yet, so this delta only adds requirements.

### Modified Capabilities

None.

## Scope

### In scope

- The three items above, in the orders module and the shared ERP client.

### Out of scope

- The API contract (schemas and OpenAPI document), web, mobile and other modules.
- ADR-0007. Its sentence saying a second lock failure answers `JA_EM_ENVIO` becomes outdated and is a follow-up for the pull request.
- ERP homologation, owned by the PM.
- The other conflict answers of a request that lost its lock, listed as a follow-up in `design.md`.

## Impact

- **Business:** a short ERP outage has a better chance of ending in a sent order instead of `ERRO_DE_ENVIO`. A double click that loses the race to a finished send shows the sent order. RN-07 and the submission key rules do not change.
- **API:** no new status code, code or field. The 500 uses the existing Problem Details answer and replaces a 409 that reported a status the order did not have. A submission with retries takes up to 1.5 s longer without `Retry-After`.
- **Database:** no migration.
- **Security:** no change in authorization; portfolio access (RN-08) is checked at the start of the request, and the read after the lock uses that same order.
- **Observability:** the 500 is logged by the existing error handler with a cause that names the saved status, without personal data.
- **Documentation:** `docs/changes/harden-order-submission.md`.
