## Context

S3T01 classifies each contract separately. A customer can have several contracts. S3T03 can identify a customer during document triage. The manager-only contracts list is unsuitable for a salesperson's workflow.

## Goals / Non-Goals

Publish the customer-level result and submission failure first. The stacked implementation will share one server decision across profile, order detail, submission service and triage. Preserve individual contract status, credit policy, order statuses and existing portfolio permissions. Exception approval is outside S3T15.

## Decisions

1. Use a calendar date or null. A boolean would lose the date required by the banner. Evaluate the latest contract end against Recife's business date. A registered future renewal immediately clears expiry.
2. Add the result to the two existing detail representations. Opening contract-list access would unnecessarily expose other customers' information. In implementation each repository reads contract dates in one query. The shared decision and the submission service own the business rule.
3. Extend the existing 422 Problem Details union with a distinct code, a required date and the standard English detail explaining renewal. Clients select the banner by code and refetch the order after refusal.
4. Apply the refusal only on a fresh submission decision. Preserve successful idempotent replay and ERP reconciliation. Check active customer first, contract second and credit third. Follow the inactive-customer path for history: retain both transitions of the attempt and add no separate refusal entry. After inconclusive reconciliation the final transition records the expiry and the unconfirmed ERP send, with the original submission key and locked items. This interpretation of the history follows the S3T15 card and the approved submit-orders-to-erp specification. Safira may adjust it during review.
5. Separate the contract and implementation deliveries. Keep the C9001-to-C9006 seed move, its test and S3T01 repository text in a dedicated implementation commit. Use isolated fixtures for new tests.

## Risks / Trade-offs

Required fields can break strict consumers or producers during rollout. Publish the schema and generated examples first and coordinate runtime rollout with consumers. The contract-only PR must not deploy a response validator that rejects the existing producer before the stacked implementation is ready.
