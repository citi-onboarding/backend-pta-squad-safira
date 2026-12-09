## Purpose

Provide monthly snapshots of historical customer activity with current customer segment and state for training churn models and comparing their predictions with a simple inactivity rule.

## ADDED Requirements

### Requirement: Identify billed purchases from complementary receivable sources

The dataset SHALL count billed purchases from receivables under RN-17. It MUST select receivables within the observed issue-date range regardless of origin. The source database enforces one title per `(numero, parcela)` across origins. A unique customer and order reference `(clienteId, pedidoErp)` SHALL represent one purchase. The purchase date SHALL be its earliest accepted issue date. Each accepted installment contributes its own value on its issue date.

#### Scenario: Receivables across the source boundary

- **WHEN** the database has an ERP title issued before 2026-10-01 and a spreadsheet title issued from that date within the observation range
- **THEN** both titles contribute to the dataset, and separate titles for the same customer and order still count as one purchase

#### Scenario: Installments under a single order

- **WHEN** a customer has two accepted installments for one order, including one issued later, and another customer has the same order reference
- **THEN** each customer has one purchase for its own order, and the first customer's later installment does not contribute value before it is issued

### Requirement: Export eligible month-end snapshots

The dataset SHALL export at most one snapshot per customer and month-end cutoff and SHALL consider only cutoffs with six full calendar months of observable history and at least 90 fully observed subsequent days. The churn window SHALL be 180 days for a construction company (a current segment that starts with "constru", ignoring case and surrounding whitespace) and 90 days for every other segment (question 18, answered by DistriLux on 2026-12-08). A customer SHALL qualify if their latest accepted purchase on or before the cutoff occurred fewer days earlier than their churn window, and only at cutoffs followed by their whole churn window of observed days.

#### Scenario: History and follow-up boundaries

- **WHEN** the first month is only partially observed and the most recent month-end has fewer than 90 observable following days
- **THEN** snapshots begin after six fully observed calendar months and omit that most recent cutoff

#### Scenario: Eligibility at the cutoff

- **WHEN** one customer buys on the cutoff, another last bought exactly 90 days before it, and a third has no purchase by the cutoff
- **THEN** only the customer who bought on the cutoff is eligible

#### Scenario: Construction company

- **WHEN** a construction company last bought 121 days before a cutoff followed by 180 observed days, and another one is at a cutoff followed by fewer than 180 observed days
- **THEN** the first one is eligible and the second one is left out of that cutoff

### Requirement: Calculate purchase features as of each cutoff

Each row SHALL contain `diasDesdeUltimaCompra`, `compras90Dias`, `compras180Dias`, `compras365Dias`, `variacaoFaturamentoPct`, `ticketMedioCentavos`, and `intervaloMedioDias`. Day windows SHALL include the cutoff and the preceding N minus one days. Revenue variation SHALL compare the sum of receivables issued in the three calendar months ending at the cutoff with the preceding three months. The CSV SHALL serialize the percentage with two decimal places and leave it empty when the earlier revenue is zero. Ticket and average gaps between consecutive purchases SHALL use the 365-day window. The ticket SHALL use observable installment value per included purchase, rounded to integer cents. An average gap SHALL be empty when fewer than two purchases are present in that window.

#### Scenario: No future purchase or installment leaks into features

- **WHEN** another purchase and an installment of an earlier purchase are issued after the cutoff
- **THEN** neither changes the purchase-feature values for that cutoff

#### Scenario: Defined window boundaries and empty comparisons

- **WHEN** a customer buys on the cutoff and on the first day of a feature window, and has no revenue in the prior three-month period
- **THEN** both purchases count in that window and the revenue variation is empty

#### Scenario: Revenue variation in the CSV

- **WHEN** a cutoff has nonzero earlier revenue and the revenue change has more than two decimal places
- **THEN** the CSV reports the percentage rounded to two decimal places

### Requirement: Reconstruct past payment and customer features

Each row SHALL contain `percentualTitulosPagosComAtraso`, `diasMediosAtraso`, `valorVencidoCentavos`, `segmento`, and `uf`. Payment metrics SHALL use accepted titles whose recorded payment occurred by the cutoff and falls in the 365-day window. The percentage SHALL be late paid titles divided by all paid titles in that window, multiplied by 100. Average late days SHALL use only late payments, and undefined payment averages or percentages SHALL be empty. Overdue value SHALL sum accepted titles issued by the cutoff, due strictly before it, and lacking a payment recorded by that day. Segment and state SHALL reflect the customer registration available when the dataset is generated for every cutoff. The export MUST remove leading and trailing whitespace from segment values. A segment that explicitly identifies a customer as inactive or blocked MUST be exported as `desconhecido`.

#### Scenario: Payment after the cutoff

- **WHEN** a title was issued and due before the cutoff and its recorded payment occurred after the cutoff
- **THEN** it contributes to overdue value and contributes neither a payment nor a delay to that cutoff's paid-title features

#### Scenario: Late payments in the selected year

- **WHEN** one of two payments in the 365-day window was late by 10 days and an older payment was also late
- **THEN** the late payment rate is 50 percent and average late days is 10

#### Scenario: Customer record updated after the cutoff

- **WHEN** the current customer record was updated after a cutoff
- **THEN** the export includes its current segment and state at that cutoff

#### Scenario: Segment encodes a customer status

- **WHEN** the current segment is an explicit inactive or blocked customer status
- **THEN** the export reports `desconhecido` as the segment and retains the current state

#### Scenario: Customer segment has surrounding whitespace

- **WHEN** the current segment begins or ends with whitespace
- **THEN** the export uses the segment with that whitespace removed

### Requirement: Label churn and calculate the simple baseline

For each eligible row, `rotulo` SHALL be 1 if there is no accepted purchase strictly after the cutoff through the last day of the customer's churn window after its latest purchase (the 90th day, or the 180th for a construction company), including that day. Otherwise it SHALL be 0. The independent `regraMaisDe60Dias` SHALL be 1 only when more than 60 days have elapsed since that latest purchase.

#### Scenario: Customer reaches the churn threshold

- **WHEN** an eligible customer has no further purchase through the 90th day after the latest purchase at the cutoff
- **THEN** the historical label is 1

#### Scenario: Customer buys by the threshold

- **WHEN** an eligible customer purchases again after the cutoff, including on the exact 90th day after the previous purchase
- **THEN** the historical label is 0

#### Scenario: Construction company buys by day 180

- **WHEN** an eligible construction company purchases again 172 days after the previous purchase
- **THEN** the historical label is 0

#### Scenario: Baseline at 60 and 61 days

- **WHEN** two eligible customers last bought 60 and 61 days before the cutoff respectively
- **THEN** their baseline values are 0 and 1, regardless of their labels

### Requirement: Establish reconciled ERP coverage

The command SHALL require a successful full ERP receivable synchronization before exporting. It MUST reject the export if any completed partial receivable run has skipped records at or after that full baseline. The latest successful run still bounds the observation window. Dated observations MUST span the transition at 2026-10-01, regardless of the origin of the first and last observed titles. Without the issue dates of skipped titles, the command MUST treat their potential effect on cutoffs and labels as unknown. A later successful incremental run alone MUST NOT clear the gap.

#### Scenario: A partial run leaves unresolved receivables

- **WHEN** a completed partial receivable run reports skipped records after the latest successful full baseline, even if an incremental run later succeeds
- **THEN** the command exits unsuccessfully, reports a safe coverage diagnostic, and leaves any previous CSV intact

#### Scenario: A full baseline restores coverage

- **WHEN** a later full receivable synchronization succeeds with a complete set of receivables
- **THEN** older partial runs do not prevent export from that baseline

### Requirement: Write a private and reproducible CSV

The administrator command `pnpm data:churn-dataset -- --output "<folder>"` SHALL read the synchronized database and write `churn-dataset.csv` as UTF-8 in an ignored dataset directory or a directory outside the repository. The stable columns SHALL include `clienteId`, `dataCorte`, the specified features and baseline, and `rotulo`. The rows SHALL be ordered by cutoff and then customer ID. The CSV MUST exclude other identifying fields, and terminal output MUST be limited to aggregate counts and safe diagnostics. The command MUST leave the database unchanged.

#### Scenario: Repeatable export

- **WHEN** the command runs twice with the same valid database snapshot and output folder
- **THEN** both files are identical, the customer ID is the only identifier, and the output includes an aggregate count of positives by cutoff

#### Scenario: Missing source coverage or unsafe output

- **WHEN** the command cannot establish the required coverage, the output argument is invalid, or a path inside the repository is outside the ignored dataset directory
- **THEN** it exits unsuccessfully, reports a safe diagnostic, and leaves any previously completed CSV intact

#### Scenario: The output directory changes while reading data

- **WHEN** a path under the ignored dataset directory is redirected outside it during the database read
- **THEN** the command rejects the destination before creating an output directory or replacing a file

### Requirement: Reconcile the published churn counts

The delivery SHALL compare the output's underlying purchase history with the PRD's two reference counts. It SHALL count distinct customers who reach the 90-day inactivity threshold between January 2025 and September 2026 and the customers still at least 90 days inactive on 2026-09-30. The check MUST use the same purchase source and daily threshold semantics as the label, with the PRD's 90-day threshold for every segment, because the PRD's counts use it. The feature documentation SHALL report observed and expected counts, explain any discrepancy, report positives by cutoff, and propose chronological training and validation with separation for the 90-day label horizon. When the observed dates support reconciliation but start after 2025-01-01, the command MUST label the observed history as partial and report its start date with the reference counts.

#### Scenario: Known purchase precedes the reference period

- **WHEN** one customer's last purchase was before January 2025 and reaches the 90-day threshold within the reference period, and another customer already reached the threshold before the reference period
- **THEN** only the first customer contributes an event during the period, and both customers contribute to September 30 inactivity if neither purchases again

#### Scenario: Reference counts differ

- **WHEN** the observed counts differ from 34 during the 21-month period or 11 at the September cutoff
- **THEN** the documentation records both differences and identifies the known source or definition effect without altering the feature values

#### Scenario: Observation starts after the reference period starts

- **WHEN** observable history starts after 2025-01-01 and extends through the September 2026 reference cutoff
- **THEN** the command reports partial history and its start date alongside the observed counts
