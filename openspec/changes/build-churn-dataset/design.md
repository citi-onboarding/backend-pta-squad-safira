## Context

The synchronized database has `Titulo` rows from DATA-04 and BACK-04, current `Cliente` records, and successful synchronization timestamps. See [the proposal](proposal.md) and [the dataset contract](specs/churn-risk-dataset/spec.md).

## Goals / Non-Goals

- Build and test a deterministic TypeScript dataset builder and an operator CLI that reads the existing database.
- Make the feature definitions, data coverage, and reference counts reproducible for DATA-06.
- Model training, model output, scheduled updates, and segment-specific thresholds are follow-up work.

## Decisions

1. **Use a single read snapshot.** `run-churn-dataset.ts` loads dotenv before database configuration, uses `createDatabase()`, and reads selected receivable and customer fields in a consistent snapshot. A completed DATA-04 load and a successful ERP receivable synchronization provide the source preconditions. A completed history load can be partial when rows are pending. `build-churn-dataset.ts` receives inputs and coverage boundaries and operates without I/O.
2. **Use civil days and explicit coverage.** Read PostgreSQL date-only columns as calendar dates. Use the repository's business date for synchronization timestamps. Start at the first observed issue date and limit observation to the earlier of the latest observed issue date and the last complete business day before the latest successful ERP receivable sync started. Check that the observed dates span 2026-10-01 using dates alone. Use fully observed calendar months and calendar-day arithmetic for window boundaries. A sync date alone would assume coverage beyond the last available event.
3. **Select titles by issue date and group purchases by customer and order.** Management approved removing the origin filter. The database key `(numero, parcela)` prevents duplicate installments across origins, including ERP upserts of spreadsheet titles. Count each customer-order key once at its first issue date, keeping installment values dated individually. The preliminary audit found two customer-order keys spanning both origins. Grouping preserves their single-purchase count.
4. **Use dated activity and the current customer registration.** Derive historical paid and overdue state from issue, due, and payment dates. Use 365-day windows for ticket, gaps, and payment-event features. Management approved using the current segment and state at every cutoff because customer history is unavailable and DATA-06 will use the current registration when scoring. Substitute `desconhecido` for segment labels that explicitly encode a blocked or inactive customer. Trim outer whitespace from every segment before export. Match the Portuguese status labels case-insensitively, including gender variants and an optional `Cliente` prefix.
5. **Use one churn threshold consistently.** Within a day, a purchase observed on day 90 prevents a churn event. The benchmark counts distinct customers whose 90-day deadline passes without a purchase from 2025-01-01 through 2026-09-30, including customers whose later purchase ends the gap. The snapshot count uses the last purchase on or before 2026-09-30. Keep purchases from before January 2025 when a known purchase can affect an event inside the period or the September snapshot. Compare these population counts independently of the rows eligible for training. When the observed issue dates start after the PRD period begins, label both counts as comparisons using partial history and print the observed start date.
6. **Use a stable private export.** Ignore `data/churn-dataset/` in this repository and document it as the normal output. Resolve CLI paths before creating or modifying files. Reject in-repository destinations outside the ignored directory, including paths that resolve outside the allowed directory through a link. Write a temporary sibling and publish by rename after generating the full CSV. Log aggregate counts. Format revenue variation to two decimal places when serializing the CSV. Use CSV escaping for UTF-8 text and avoid spreadsheet formula interpretation for categorical fields.
7. **Propose a purged chronological split.** Use the latest three usable cutoffs for validation when enough cutoffs exist. Keep training cutoffs whose label horizon ends before the earliest validation cutoff. Document the actual split and keep the identifier and baseline out of model inputs.

## Review decisions

- **ERP coverage is based on a reconciled full load.** BACK-04 can advance the receivable cursor after a partial run that skipped titles. Sync reports identify skipped titles without their issue dates, so the command will refuse a snapshot with skipped receivables since the latest successful full synchronization. A later successful incremental synchronization alone does not recover those titles. A new successful full synchronization establishes a fresh baseline. The feature guide describes the recovery procedure using a fresh local database while preserving the previous run records.
- **Current title versions are a documented source limitation.** BACK-04 can replace a receivable's amount or due date after its issue date. DATA-05 uses the current stored version, since the existing schema provides no historical versions. The review follow-up treats this as a source limitation. The feature guide records which columns can change after a later correction.
- **Revalidate the destination after obtaining the snapshot.** Check the original path and its resolved destination again before creating directories. Keep the existing validation before writing or replacing the CSV. The local operator owns the output directory and keeps its parent directories stable during export. On Windows, the directory access permissions protect the temporary and published CSV. The preflight catches redirects during data loading. Protection against an actor swapping directories between filesystem calls would require filesystem-specific coordination.
- **Exercise the real database reader.** Cover both origins on either side of 2026-10-01, purchase grouping across title numbers, and a partial incremental synchronization in the PostgreSQL integration suite. Retain the existing unit checks for labels and as-of features.

## Audit of the validation database

- The read-only audit found 0 spreadsheet titles issued on or after 2026-10-01 and 0 ERP titles before that day. The conditional search for spreadsheet titles already represented in the ERP by a different number therefore had no candidates.
- The distinct current segments were `Construtora`, `Indústria`, `Instaladora`, and `Revenda`. None represents a blocked or inactive customer.

## Risks / Trade-offs

- Current segment and state can differ from the values at historical cutoffs. Treat them as an export-time assumption and evaluate segment-specific results in DATA-06. Use state for management reporting.
- Early 365-day windows can be shorter than 365 observed days. The six-month eligibility rule means those rows still belong in the export. Document the available coverage.
- The initial local database configuration did not accept connections. The preliminary audit used a fresh disposable PostgreSQL database with the merged DATA-04 command and a successful BACK-04 sync. The audit counted 7,921 accepted spreadsheet titles and all 516 stored ERP titles, with 4,895 customer-order keys and two keys spanning both origins. Three ERP titles were issued on 2026-12-03. The last complete observation day was 2026-12-02, so the export included 513 ERP titles. The independent aggregate query reproduced 34 customers during the reference period and 11 at 2026-09-30. Counting a new purchase on day 90 as churn raised the first count to 35. The delivered CLI reproduced the independent counts.
- Whether the 90-day rule fits each segment is still pending with Fernanda. DATA-05 applies the common RN-18 rule and supplies segment to DATA-06 for that evaluation.

## Migration Plan

Run ERP synchronization and DATA-04 against the intended local database, then invoke the dataset CLI. Export files can be regenerated from the same snapshot. The change requires no migration.
