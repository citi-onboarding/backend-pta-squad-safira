# DATA-05 churn dataset variables

## Generate the dataset

Apply the existing database migrations, complete the ERP receivable synchronization (BACK-04), and load the legacy spreadsheets (DATA-04) into the intended local database. Reconcile source coverage before using the export for training. From this worktree, use the project's dotenv configuration or point `DOTENV_CONFIG_PATH` to the appropriate environment file.

```sh
pnpm data:churn-dataset -- --output "data/churn-dataset"
```

The command reads PostgreSQL and writes `churn-dataset.csv` as UTF-8. Use the Git-ignored `data/churn-dataset/` directory in a private checkout or a private location outside the repository. On Windows, restrict access to the destination directory before export because created files inherit its access permissions. A successful export exits with code 0 and prints aggregate counts. Invalid arguments, insufficient coverage, and database or file failures exit with code 1 and a safe diagnostic.

The CSV is sorted by `dataCorte` and `clienteId`. It contains the customer ID as its sole identifier. Blank cells represent undefined comparisons, insufficient observations for a feature, or unavailable customer attributes. CSV quoting preserves separators and quotes. Spreadsheet formula prefixes in text are escaped with an apostrophe. `variacaoFaturamentoPct` is written with two decimal places. `intervaloMedioDias`, `percentualTitulosPagosComAtraso`, and `diasMediosAtraso` retain their calculated precision.

The coverage gate requires evidence of a successful full ERP receivable synchronization. A completed partial run with skipped titles after that baseline blocks export, even if a later incremental run succeeds. A new successful full synchronization establishes a fresh baseline. The skipped-title report omits issue dates, so the potential gap can affect any cutoff or label window.

### Restore coverage in a disposable database

Use a new empty local PostgreSQL database when incremental syncs leave a gap in the current validation database.

1. Point the project's local database configuration at the new database and apply the tracked migrations with `pnpm db:migrate:deploy`.
2. Start the API with `pnpm dev`. Wait for its initial ERP cycle to finish and confirm that the receivable run completed with `modo = COMPLETA`, `resultado = SUCESSO`, and zero skipped rows.
3. Load the intended spreadsheets with `pnpm data:load -- --input "<folder>"`, then run the dataset export above.

Keep the original database and sync records for audit. A later incremental success on the old database cannot establish that previously skipped titles were recovered.

## Population and observation dates

A billed purchase comes from `Titulo`, grouped by `(clienteId, pedidoErp)` with the earliest accepted issue date. Each installment contributes its own cent amount on its own issue date. Select titles by issue date within the observation window, regardless of origin. The database enforces uniqueness by `(numero, parcela)` across both origins. Customer eligibility requires an observed purchase on or before the cutoff and recency below the customer's churn window: 180 days for construction companies (segment starting with "constru") and 90 for the rest (question 18, `src/shared/churn/churn-window.ts`). A construction company only enters cutoffs followed by 180 observed days. The PRD reconciliation below keeps 90 days for every segment.

Generate month-end cutoffs after six fully observed calendar months and with 90 observed days of follow-up. The first accepted issue date defines the left edge. The earlier of the latest observed issue and the previous business day at the start of the last successful ERP receivable sync bounds follow-up. Sales and payments use calendar dates. The sync boundary uses America/Recife, and observed issue dates must span 2026-10-01.

## Columns

| Column                                              | Definition                                                                                                                                                                                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clienteId`                                         | Internal customer identifier for joining and auditing. Exclude it from model inputs.                                                                                                                                        |
| `dataCorte`                                         | Month-end snapshot date in `YYYY-MM-DD`. Use it for the temporal split.                                                                                                                                                     |
| `diasDesdeUltimaCompra`                             | Calendar days from the latest purchase observed at the cutoff. A purchase on the cutoff yields 0.                                                                                                                           |
| `compras90Dias`, `compras180Dias`, `compras365Dias` | Distinct purchases in the corresponding period. The cutoff and preceding N minus one days are included.                                                                                                                     |
| `variacaoFaturamentoPct`                            | Percentage change from the prior three calendar months to the three months ending at the cutoff, using amounts by issue date. The CSV rounds this percentage to two decimal places. Blank when the earlier revenue is zero. |
| `ticketMedioCentavos`                               | Sum of installments issued by the cutoff for purchases in the last 365 days, divided by the number of those purchases and rounded to integer cents.                                                                         |
| `intervaloMedioDias`                                | Mean calendar gap between consecutive purchases in the last 365 days. Blank when fewer than two purchases qualify.                                                                                                          |
| `percentualTitulosPagosComAtraso`                   | Percentage of recorded payments in the last 365 days that occurred after the due date. Blank when no recorded payments qualify.                                                                                             |
| `diasMediosAtraso`                                  | Average days after the due date for those late payments. Blank when none qualify.                                                                                                                                           |
| `valorVencidoCentavos`                              | Amount of accepted titles issued on or before the cutoff and due strictly before it, with no payment recorded by that day.                                                                                                  |
| `segmento`, `uf`                                    | Customer segment and state from the registration available when the dataset is generated. Status-like segments are exported as `desconhecido`.                                                                              |
| `regraMaisDe60Dias`                                 | Baseline comparison flag. It is 1 when recency exceeds 60 days and 0 otherwise.                                                                                                                                             |
| `rotulo`                                            | RN-18 target. It is 1 when the customer makes no purchase after the cutoff through the 90th day after the latest observed purchase. A purchase on that deadline makes the target 0.                                         |

## How the cutoff protects against leakage

Feature calculations include only titles issued by the cutoff and payments recorded by that date. A title paid later still contributes to its historical overdue balance if it was already due. A later installment on an older order contributes value only once issued. The label uses subsequent purchases exclusively for its outcome window.

The database stores current versions. A later ERP correction to an earlier title can change the reconstructed revenue, ticket, overdue amount, late-payment percentage, and average days late. The prior amount and due date are unavailable. Treat this as a source limitation when evaluating the dataset.

A receivable marked `PAGO` with a missing `pagamento` date is treated as unpaid. It contributes to `valorVencidoCentavos` at cutoffs after its due date, which can overstate the overdue balance. The read-only audit found zero such rows in the disposable validation database.

**Customer attribute assumption.** `segmento` and `uf` come from the customer registration as of dataset generation and are copied to every eligible cutoff. The source has no history for these fields, so they can reflect changes after a cutoff or its label window. DATA-06 uses the current registration at scoring time as well. Keep segment available for evaluating how the 90-day rule performs across groups, including construction companies, and retain state for management reporting.

Review distinct segments before training. The export replaces explicit Portuguese labels for inactive or blocked customers with `desconhecido`, for example `Inativo` and `Cliente Bloqueada`. The export trims leading and trailing whitespace from all segment values. Status matching is case-insensitive. Preserve the same normalization and mapping at scoring time to keep segment categories consistent and status labels out of model inputs.

## Validated counts

The first cutoff is 2025-07-31 because the first accepted issue is 2025-01-02, leaving January partially observed. The holiday on January 1 provides no evidence about the start of the source extract. February through July are the first six full calendar months, so June 30 does not qualify as a cutoff. The last cutoff is 2026-08-31 because its 90-day horizon ends on 2026-11-29, within coverage through 2026-12-02. The following cutoff would require observations through 2026-12-29. This yields 14 cutoffs.

The disposable PostgreSQL database used a successful full BACK-04 synchronization and the merged DATA-04 command. The export used 7,921 accepted spreadsheet titles dated 2025-01-02 through 2026-09-30 and 513 ERP titles dated 2026-10-01 through the last fully observed day, 2026-12-02. The database audit counted 516 ERP titles in total, including three issued on 2026-12-03 beyond the export boundary. The legacy load reported 43 pending receivable rows. Its resulting accepted rows are the input to this comparison. A separate read-only count found 0 titles of ERP origin before 2026-10-01 in this validation database. The same audit found 0 spreadsheet titles issued on or after 2026-10-01. There were therefore no such titles to check for a different ERP number.

The validation database contained four current segments: `Construtora`, `Indústria`, `Instaladora`, and `Revenda`. None indicates that a customer is inactive or blocked. The regenerated export populated the 84 rows that previously lacked current segment and state. All 1,548 rows have both fields populated, and none required `desconhecido`. The other feature values and PRD totals matched the earlier export during the customer attribute follow-up. Revenue variation is now formatted to two decimal places in the CSV. Repeated exports from the same snapshot are byte-identical.

| Cutoff     | Rows      | Positive labels | Baseline positives |
| ---------- | --------- | --------------- | ------------------ |
| 2025-07-31 | 114       | 6               | 6                  |
| 2025-08-31 | 112       | 5               | 5                  |
| 2025-09-30 | 113       | 3               | 2                  |
| 2025-10-31 | 114       | 6               | 4                  |
| 2025-11-30 | 112       | 5               | 0                  |
| 2025-12-31 | 113       | 8               | 3                  |
| 2026-01-31 | 111       | 7               | 5                  |
| 2026-02-28 | 111       | 7               | 3                  |
| 2026-03-31 | 110       | 7               | 4                  |
| 2026-04-30 | 110       | 6               | 3                  |
| 2026-05-31 | 109       | 5               | 6                  |
| 2026-06-30 | 106       | 5               | 3                  |
| 2026-07-31 | 105       | 6               | 3                  |
| 2026-08-31 | 108       | 5               | 7                  |
| **Total**  | **1,548** | **81**          | **54**             |

| PRD check                                                                         | Expected | Observed |
| --------------------------------------------------------------------------------- | -------: | -------: |
| Distinct customers who reached 90 days during January 2025 through September 2026 |       34 |       34 |
| Customers at least 90 days inactive on 2026-09-30                                 |       11 |       11 |

The period comparison counts customers once. Known purchases before the reference period still contribute when their 90-day deadline falls within it or when they are the latest purchase known on the reference day. The September figure is a separate snapshot of the latest purchase known by that date. A purchase on the 90th day prevents the event. Counting that boundary as an event during preliminary verification produced 35 instead of 34. The CLI marks the reference comparison as partial when the first observed issue date is later than 2025-01-01. In this validation database the first issue is on 2025-01-02, so both PRD figures are counts from that partial history.

## Temporal split for DATA-06

Use 2025-07-31 through 2026-03-31 for training (1,010 rows and 54 positives). Hold out the April and May 2026 cutoffs (219 rows and 11 positives) to separate label windows from validation. Use 2026-06-30, 2026-07-31, and 2026-08-31 for validation (319 rows and 16 positives). The final training cutoff's 90-day horizon ends on 2026-06-29, before the first validation date.

Fit preprocessing on the training cutoffs and compare validation predictions with `regraMaisDe60Dias`. Early cutoffs have fewer than 365 observed days. DATA-06 owns training, evaluation of the current 90-day rule by segment, and publication of the modeled risk. Fernanda's decision on segment-specific thresholds is pending.

[Dataset specification](../../openspec/changes/build-churn-dataset/specs/churn-risk-dataset/spec.md) · [Change summary](../changes/build-churn-dataset.md)
