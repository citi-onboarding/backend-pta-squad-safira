## 1. SDD

- [x] 1.1 Specify the growing wait, the contended submission answers and the lock refactor, and map the callers of `submissionConflict`.
- [x] 1.2 Record the developer's decisions: the other callers of `submissionConflict` are a follow-up, and a 429 without `Retry-After` gets the growing wait.
- [x] 1.3 Obtain confirmation before starting Red.

## 2. Red

- [x] 2.1 Write the submission tests for the wait: 503 without `Retry-After` twice and 429 without `Retry-After` twice (500 ms and 1000 ms), no wait after the third attempt, `Retry-After` precedence, and a wait past the deadline ending the send with the real number of attempts in the reason. Inject the wait double in the test setup.
- [x] 2.2 Write the tests for the contended submission: order saved as ENVIADO_AO_ERP between the lock and the second read (200), each saved status after the second lock failure and after the lock, no `statusPedido` different from the saved status, and the 500 with its cause. Replace "answers JA_EM_ENVIO after the second lock fails, without a loop".
- [x] 2.3 Write the tests of the shared wait calculation.
- [x] 2.4 Run the focused tests, report the real failures and obtain confirmation before Green.

## 3. Green

- [x] 3.1 Export the wait calculation from `src/shared/erp/` and use it in the read retry, with the existing ERP client tests unchanged.
- [x] 3.2 Inject the wait into `OrdersService`, use it in `createOrderInErp` and pass it where the service is mounted.
- [x] 3.3 Answer by the saved status after the second lock failure and in the check right after the lock.
- [x] 3.4 Run the focused tests, report the results and obtain confirmation before Refactor.

## 4. Refactor

- [x] 4.1 Move the lock decision to the service, reduce `lockSubmission` to the conditional update and update `orders-test-doubles.ts`. No test changes for this item; run the submission tests before and after.
- [x] 4.2 Review names and duplication, then rerun the focused tests.

## 5. Consolidation

- [x] 5.1 Run `pnpm format:check`, `pnpm verify` (typecheck and strict OpenSpec validation included), `pnpm test:coverage`, `pnpm build` and `pnpm test:integration`, and record the results in `docs/changes/harden-order-submission.md`.
- [x] 5.2 List the ADR-0007 sentence about the second lock failure as a follow-up in the pull request. Recorded in "Follow-ups for the PR" of the change document, with the other callers of `submissionConflict` and the missing integration test.
- [x] 5.3 Keep the change open until explicit archive confirmation.
