# Architecture Decision Records

Architecture Decision Records capture consequential technical choices that future contributors need to understand.

## When to create an ADR

Create an ADR when a decision changes a durable system boundary or data contract, introduces a significant dependency or infrastructure provider, establishes a security/privacy/compatibility invariant, or resolves a recurring disagreement whose context would otherwise be lost.

Skip it for routine implementation details, formatting choices, or a local and reversible change without a real trade-off — record that instead in `docs/changes/<change-id>.md`, with `Not applicable` and the rationale. Always make this evaluation explicit in the change summary before archiving an OpenSpec change.

## Creating an ADR

1. Copy `docs/templates/adr.md`.
2. Assign the next sequential four-digit number with a kebab-case title (e.g. `0001-authentication-strategy.md`).
3. Link the ADR to its OpenSpec change and change summary when applicable.
4. Complete every mandatory section; use `Not applicable` instead of removing one.

## Status and lifecycle

`Proposed` → `Accepted` (or `Rejected`). An accepted ADR can later become `Deprecated` or `Superseded`. Never rewrite an accepted ADR to erase history — create a new one and link both records instead.

## Index

| Number                                                                   | Title                                                                   | Status   | Superseded by |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------- | -------- | ------------- |
| [0013](0013-notices-read-contracts-through-the-app.md)                   | Notices read contracts through the app and share the contract list item | Proposed | —             |
| [0012](0012-portfolio-as-salesperson-codes-resolved-with-the-session.md) | The portfolio is a list of salesperson codes resolved with the session  | Proposed | —             |
| [0011](0011-shared-customer-contract-expiry-rule.md)                     | One shared customer contract expiry rule that blocks submission         | Proposed | —             |
| [0010](0010-churn-operator-command-boundary.md)                          | Allow the churn operator command to compose the churn module            | Accepted | —             |
| [0009](0009-persist-triage-pdfs-on-a-mounted-volume.md)                  | Persist triage PDFs on a mounted volume                                 | Accepted | —             |
| [0008](0008-dashboard-sales-are-orders-placed.md)                        | Dashboard sales are the orders placed                                   | Proposed | —             |
| [0007](0007-idempotent-order-submission.md)                              | Idempotent order submission and reconciliation                          | Proposed | —             |
| [0006](0006-churn-uses-current-customer-attributes.md)                   | Use current customer attributes for churn                               | Proposed | —             |
| [0005](0005-available-credit-deducts-unbilled-orders.md)                 | Available credit deducts unbilled orders, from one shared rule          | Accepted | —             |
| [0004](0004-document-reading-approach-for-triage.md)                     | Document reading approach for the triage agent                          | Accepted | —             |
| [0003](0003-in-process-erp-sync-schedule-with-database-lock.md)          | In-process ERP sync schedule with a database lock                       | Proposed | —             |
| [0002](0002-signed-session-token-and-argon2id.md)                        | Signed session token in a cookie and argon2id password hashing          | Accepted | —             |
| [0001](0001-erp-access-through-a-single-shared-client.md)                | ERP access through a single shared client                               | Accepted | —             |

<!--
Add one row per ADR, newest first.
Status values: Proposed · Accepted · Rejected · Deprecated · Superseded
Leave "Superseded by" as — unless the ADR was replaced.
-->
