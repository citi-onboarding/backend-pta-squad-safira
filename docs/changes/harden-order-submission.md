---
change_id: harden-order-submission
date: 2026-12-10
status: in-progress
owners: [biaholandac]
tags: [orders, erp, idempotency, qa-01, s3t17]
related_adrs: [ADR-0007]
openspec_change: openspec/changes/harden-order-submission/
---

# Harden order submission (QA-01, S3T17)

## Objective

Make `POST /pedidos/{id}/enviar` pace its ERP create retries and answer a contended submission by the status actually saved.

## Change made

**Growing wait between create attempts**

- `erpRetryDelayMs(attempt, retryAfterSeconds?, baseMs)`, exported by `src/shared/erp/erp-client.service.ts`, holds the one wait calculation: `Retry-After` in milliseconds when the ERP sends it, otherwise the base delay (500 ms by default) doubled at each attempt.
- The read retry calls it with its own configurable base delay. Its counters, attempt limits and 60 s limit on `Retry-After` did not change.
- `OrdersService` received a 5th constructor parameter, `wait(ms)`, defaulting to a real timer. `src/app/create-app.ts` passes it, and the tests inject a recording double.
- `createOrderInErp` now waits after every retried failure, not only when `Retry-After` is present. A `Retry-After` of 0 still means no wait, and a wait that would reach the deadline rethrows the ERP error.

**Contended submission**

- The new private method `answerContendedSubmission` answers by the saved status. It is used after the second lock failure, which reads the order again inside the portfolio, and in the check right after the lock.
- `submissionConflict` did not change.

**Lock decision in the service (no behavior change)**

- `mayTakeSubmissionLock(order, now)` allows a start status, or an `ENVIANDO` older than `SUBMISSION_LEASE_MS` (180 000 ms, the former literal). When it refuses, the repository is not called.
- `lockSubmission` is now one conditional update on the id, status and update time of the order as read, with the history entry in the same transaction. `staleBefore` left `LockSubmissionInput`, and the in-memory double follows the same condition.
- `SUBMISSION_START_STATUSES`, `SubmissionStartStatus` and `isSubmissionStartStatus` are now private to `orders.service.ts`.

## Resulting behavior

- Without `Retry-After`, after no answer, an unavailable ERP or the usage limit (429), the second create attempt waits 500 ms and the third 1000 ms. A wait that would reach the two-minute deadline ends the send, and the history counts only the attempts made.
- A `Retry-After` from the ERP takes precedence over these values.
- A contended submission answers 200 for ENVIADO_AO_ERP, 409 `ENVIO_NAO_PERMITIDO` for the finance statuses, 409 `JA_EM_ENVIO` for ENVIANDO, and 500 for an order still in RASCUNHO, BLOQUEADO_POR_CREDITO or ERRO_DE_ENVIO.

## Impact

No contract, migration or permission change. A failing submission can take up to 1.5 s longer without `Retry-After`.

## Validations executed

Run on 2026-12-10, after the merge with `develop` and the review fixes, with Node.js 24.22.1 (`engines` asks for 22.12.0 or later) and Docker 29.10.1.

| Command                                                        | Result                                                                                                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format:check`                                            | Passed                                                                                                                               |
| `pnpm verify`                                                  | Passed: typecheck, lint, 1968 tests in 104 files, 3 architecture tests, 33 OpenSpec items with 0 failures, OpenAPI and skills checks |
| `pnpm test:coverage`                                           | Passed: 1968 tests; statements 98.48%, branches 95.04%, functions 97.72%, lines 98.73%                                               |
| `pnpm build`                                                   | Passed                                                                                                                               |
| `pnpm test:integration`                                        | Passed: 19 test files / 268 tests                                                                                                    |
| `pnpm exec openspec validate harden-order-submission --strict` | Passed: the change is valid                                                                                                          |

`pnpm test:container` was not run: runtime delivery, migrations, health checks and Docker files did not change.

## Related artifacts

- [Proposal](../../openspec/changes/harden-order-submission/proposal.md)
- [Design](../../openspec/changes/harden-order-submission/design.md)
- [Tasks](../../openspec/changes/harden-order-submission/tasks.md)
- Spec: [`order-submission`](../../openspec/changes/harden-order-submission/specs/order-submission/spec.md)
- [ADR-0007](../adr/0007-idempotent-order-submission.md)

## Usage

Not applicable.

## Implementation notes

- The 500 for a disputed lock was decided without consulting the PM because of the tight deadline; it can be revisited.

## Follow-ups for the PR

1. **ADR-0007 is outdated on the second lock failure.** It says: "An order still in a lock status gets one more lock attempt; a second failure answers JA_EM_ENVIO, so every path ends." A second failure now answers by the saved status. Every path still ends, with no loop. **Done in the PM review of PR #73:** ADR-0007 now describes the answer by the saved status, the wait between create attempts, and the lock decision in the service.
2. **Three other callers of `submissionConflict` were not changed:** `finish` (when `finishSubmission` writes nothing), the catch of `PedidoNaoEstaEnviandoError` and the lease check of `createOrderInErp`. They can still answer `JA_EM_ENVIO` with `statusPedido: ENVIANDO` for an order saved in another status. It happens only after the request lost its lock, which takes more than three minutes while the deadline is two. Proposal: apply the same status table to them, taking care that a 500 raised inside the `try` of `submitOrder` would be handled as a submission failure.
