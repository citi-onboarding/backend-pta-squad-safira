## Context

See `proposal.md`. `OrdersService.submitOrder` takes a conditional lock, reads the order again and runs the checks and the ERP create under a two-minute deadline (ADR-0007). `createOrderInErp` makes up to three attempts and waits only when the ERP sends `Retry-After`. The read retry of the ERP client has the growing wait inside `nextDelay`, internal to `createErpClient`.

## Goals / Non-Goals

**Goals:** pace the create retries, answer contended submissions by the saved status in the two places named by QA-01, and move the lock decision to the service.

**Non-Goals:** changing the contract, ADR-0007, the number of attempts, the deadline, the lease time, the reconciliation or the read retry behavior.

## Decisions

### 1. One exported wait calculation in `src/shared/erp/`

A pure function receives the number of the failed attempt, the optional `Retry-After` in seconds and the base delay (500 ms by default), and returns the wait in milliseconds: `Retry-After × 1000` when present, otherwise `base × 2^(n-1)`.

- The reads keep `nextDelay` with its counters, the 60 s limit on `Retry-After` and the attempt limits; only the arithmetic moves out. Their configurable base delay is passed to the function.
- The submission calls it with its attempt number for every failure it already retries: no answer, ERP unavailable and usage limit (`ErpLimiteDeUsoError`). A 429 without `Retry-After` therefore waits too, as in the reads, because the portal waits when the usage limit is reached (RN-15).
- The submission calls it after a failed attempt only when another one is allowed. The comparison with the deadline stays in `createOrderInErp`, as today for `Retry-After`: `now + wait >= prazoFinal` rethrows the ERP error, so the history counts the attempts made.
- A `Retry-After` of 0 still means no wait.
- The 60 s limit is a read rule and is not applied to the submission, which is already bounded by the deadline.

Rejected: retrying creates inside the ERP client (ADR-0007), and a second copy of the formula in the orders module.

### 2. The wait is injected into `OrdersService`

A new constructor parameter, `wait(ms)`, after `logger`, defaulting to a real timer. `src/app/create-app.ts`, the only place that mounts the service for the application, passes it. The default keeps the existing test constructions valid; tests that reach a retry inject a recording double.

Rejected: Vitest fake timers, which would leave the service reaching for a global that the clock injection already avoids.

### 3. Contended submission answers by the saved status

Decided without consulting the PM because of the tight deadline; it can be revisited.

| Saved status                                   | Answer                  |
| ---------------------------------------------- | ----------------------- |
| ENVIADO_AO_ERP                                 | 200 with the order      |
| AGUARDANDO_FINANCEIRO, APROVADO, RECUSADO      | 409 ENVIO_NAO_PERMITIDO |
| ENVIANDO                                       | 409 JA_EM_ENVIO         |
| RASCUNHO, BLOQUEADO_POR_CREDITO, ERRO_DE_ENVIO | 500, cause in the log   |

The last row is for a disputed lock. Why 500:

- No 409 of the contract accepts these statuses: `JA_EM_ENVIO` only carries ENVIANDO, and `ENVIO_NAO_PERMITIDO` only the finance statuses.
- 503 `CREDITO_NAO_CONFERIDO` would make the screen talk about credit, which is false.
- With the 500 the web reads the order again and, as it is still editable, shows "Não foi possível enviar o pedido. Tente de novo.", which is true.

The cause is a plain `Error` naming the saved status, which the existing error handler logs. There is no loop (ADR-0007). The table has no exception for an order emptied meanwhile: it is also a 500, and the next submission answers `PEDIDO_SEM_ITENS`.

The answer is a new private step of the service, used after the second lock failure (which reads the order again, inside the portfolio) and in the check right after the lock. It leaves `submissionConflict` unchanged.

### 4. Callers of `submissionConflict`

| #   | Caller                                           | Status passed       | In scope | Note                               |
| --- | ------------------------------------------------ | ------------------- | -------- | ---------------------------------- |
| 1   | `resolveSubmissionStatus`                        | saved, finance only | No       | Already correct                    |
| 2   | `submitOrder`, first lock failure, ENVIANDO      | saved               | No       | Already correct                    |
| 3   | `submitOrder`, second lock failure               | literal ENVIANDO    | **Yes**  | Replaced by the step of decision 3 |
| 4   | `submitOrder`, check right after the lock        | saved               | **Yes**  | Replaced by the step of decision 3 |
| 5   | `finish`, when `finishSubmission` writes nothing | saved, read again   | No       | Follow-up, see Limitations         |
| 6   | catch of `PedidoNaoEstaEnviandoError`            | saved, read again   | No       | Follow-up, see Limitations         |
| 7   | `createOrderInErp`, lease check before a create  | saved, read again   | No       | Follow-up, see Limitations         |

### 5. The service decides who may take the lock

The service checks that the order it read may start a submission: a status of `SUBMISSION_START_STATUSES`, or ENVIANDO with a lease older than three minutes. Otherwise the lock attempt fails without touching the database. The repository keeps one conditional update, matching the id, the status and the update time of that order, plus the history entry in the same transaction. `staleBefore` leaves the input, and the repository no longer imports the status rules from the service.

The input keeps the `order`, whose status is the expected one, so the current lock race tests stay as they are. Only `orders-test-doubles.ts` follows the interface.

The condition on a start status becomes the exact status read instead of any start status. Every status change also changes the update time, which was already in the condition, so the outcome is the same.

## Risks / Trade-offs

- [The waits add up to 1.5 s to a failing submission] → inside the two-minute deadline and the three-minute lease.
- [The 500 is reachable only by a race and looks like a bug in logs] → the cause names the saved status.
- [Callers 5 to 7 can still report `statusPedido: ENVIANDO` for another status] → accepted for this change, see Limitations and Follow-ups.

## Migration Plan

No database or contract change. Rollback is reverting the pull request.

## Limitations and Follow-ups

**Callers 5 to 7 of `submissionConflict` are not changed.**

- **Where:** `finish` (when `finishSubmission` writes nothing), the catch of `PedidoNaoEstaEnviandoError` and the lease check of `createOrderInErp`, all in `orders.service.ts`.
- **What:** the function answers `JA_EM_ENVIO` with `statusPedido: ENVIANDO` for any status outside the finance ones, even for an order saved as ENVIADO_AO_ERP, ERRO_DE_ENVIO, RASCUNHO or BLOQUEADO_POR_CREDITO.
- **When:** only after the request lost its lock, which takes more than three minutes while the submission deadline is two.
- **Proposal:** apply the table of decision 3 to the three callers. The catch of `submitOrder` needs care, because it rethrows only the two 409 codes: a 500 raised inside the `try` would be handled as a submission failure.

The guarantee of never reporting a different `statusPedido` covers only the contended submission of the spec.
