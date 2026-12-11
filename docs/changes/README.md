# Change Documentation

This directory holds the living documentation for each shipped feature or
change in this project.

Each file describes the current state of a change — not a changelog of what
happened over time, but a snapshot of what exists and how it works, kept up
to date as the change evolves.

## How to create a new change doc

1. Copy `docs/templates/change.md` into this directory.
2. Rename it to match the OpenSpec `change-id` for this change (same
   identifier used in `openspec/changes/`).
3. Fill in the front matter and all required sections (`Objective`,
   `Change made`, `Resulting behavior`, `Impact`, `Validations executed`,
   `Related artifacts`). `Usage` and `Implementation notes` are optional.
4. The doc is created or updated within the same branch/PR as the change
   itself, finalized during Consolidation — after tests pass and
   `openspec validate --strict` succeeds — not written after the fact in a
   separate PR.
5. If this change also produced an architectural decision that meets the ADR
   trigger criteria (see `docs/adr/README.md`), open a corresponding
   `docs/adr/NNNN-*.md` and reference it via `related_adrs` in this doc's
   front matter. Most changes won't need one — that's expected, not a gap.
6. Open a Pull Request for team review.
7. After merge, update the table below.

## Index

| Change ID                            | Title                                                           | Status      | Related ADRs                 |
| ------------------------------------ | --------------------------------------------------------------- | ----------- | ---------------------------- |
| handle-contract-notices              | Contract and order notices for the sales manager (E03, backend) | in-progress | ADR-0013                     |
| add-contract-proposal                | Contract proposal from triage (IA-04)                           | in-progress | ADR-0004, ADR-0011           |
| harden-order-submission              | Harden order submission (QA-01)                                 | in-progress | ADR-0007                     |
| add-vacation-substitute              | Vacation substitute (S3T18)                                     | in-progress | ADR-0012                     |
| add-order-draft-from-document        | Review a purchase order PDF and open a linked draft (IA-03)     | in-progress | ADR-0004, ADR-0005, ADR-0011 |
| harden-triage-agent                  | Triage agent limits, retry, record, and cost (IA-05)            | in-progress | ADR-0004                     |
| score-churn-risk                     | Score and publish churn risk (DATA-06)                          | in-progress | ADR-0003, ADR-0006, ADR-0010 |
| add-first-administrator              | First administrator and user management (BACK-14)               | in-progress | —                            |
| add-document-triage                  | Document triage (IA-02)                                         | in-progress | ADR-0009                     |
| add-churn-risk-list                  | Churn-risk list API (FRONT-10, S3T05)                           | in-progress | —                            |
| add-overdue-client-salesperson-code  | Salesperson code of each overdue client (FRONT-07)              | in-progress | —                            |
| add-contract-deadlines               | Contract deadlines API (BACK-11)                                | in-progress | —                            |
| report-weekly-sales                  | Weekly sales are the orders placed (question 16)                | in-progress | ADR-0008                     |
| build-churn-dataset                  | Churn training dataset (DATA-05)                                | in-progress | ADR-0006                     |
| add-order-list                       | Order list API (BACK-10)                                        | in-progress | —                            |
| add-authentication-and-users         | Authentication and user management (BACK-01)                    | shipped     | ADR-0002                     |
| submit-orders-to-erp                 | Submit orders to the ERP (BACK-08)                              | in-progress | ADR-0007                     |
| add-order-assembly                   | Order assembly API (BACK-06)                                    | in-progress | —                            |
| clean-legacy-history                 | Cleaning and deduplication of the legacy history (DATA-03)      | in-progress | —                            |
| redact-database-error-logs           | Keep query values out of database error logs                    | shipped     | —                            |
| add-customer-search-and-profile      | Customer search and profile (BACK-05)                           | shipped     | —                            |
| link-salesperson-to-erp-name         | Link a salesperson to the ERP salesperson name                  | shipped     | —                            |
| sync-clients-and-products            | Client and product synchronization with the ERP (BACK-03)       | shipped     | ADR-0003                     |
| diagnose-legacy-spreadsheets         | Diagnosis of the legacy spreadsheets (DATA-02)                  | shipped     | —                            |
| sync-receivables-and-run-records     | Receivable synchronization and ERP sync run records (BACK-04)   | shipped     | ADR-0003                     |
| evaluate-document-reading-for-triage | Evaluate document reading for triage                            | in-progress | ADR-0004                     |
| integrate-distrilux-erp              | Integrate the DistriLux ERP                                     | shipped     | ADR-0001                     |
| create-backend-foundation            | Create the backend foundation                                   | shipped     | —                            |

<!--
Add one row per change doc.
Possible status values: in-progress · shipped · deprecated
Leave "Related ADRs" as — when the change didn't meet the ADR trigger criteria.
-->
