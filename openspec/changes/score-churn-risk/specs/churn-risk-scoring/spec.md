## Purpose

Measure how early the churn model warns about lost customers and publish a complete weekly portfolio of explainable risks for active customers.

## ADDED Requirements

### Requirement: Train and validate on separated historical cutoffs

Training SHALL use the DATA-05 monthly dataset and fit preprocessing and model parameters exclusively on the training cutoffs from 2025-07-31 through 2026-03-31. The 2026-04-30 and 2026-05-31 cutoffs SHALL be excluded. Validation SHALL use 2026-06-30 through 2026-08-31. The predictor set MUST exclude `clienteId`, `dataCorte`, `regraMaisDe60Dias`, and `rotulo`.

#### Scenario: Keep the 90-day training outcome window out of validation

- **GIVEN** the dataset contains cutoffs in the training, excluded, and validation periods
- **WHEN** the observations are split for training and validation
- **THEN** the last training outcome window ends on 2026-06-29, the April and May rows appear in neither set, and the June through August rows appear only in validation

#### Scenario: Fit preprocessing only on training observations

- **GIVEN** a synthetic validation row with extreme numeric values and a category absent from training
- **WHEN** the training preprocessing and predictor set are prepared
- **THEN** the validation row does not change the learned means, scales, or categories, and the identifier, cutoff, baseline, and target are absent from the predictors

### Requirement: Report the early-warning comparison and band thresholds

The report SHALL record the temporal split, observed row and positive counts, model and `regraMaisDe60Dias` results, precision and coverage for `ALTO`, validation-derived global thresholds for `ALTO`, `MEDIO`, and `BAIXO`, and source and sample limitations. The early-warning comparison under US-026 SHALL count distinct customers with a positive 90-day outcome in the validation follow-up who receive a warning at least 30 days before that event on a validation cutoff with recency at most 60 days. Apply the same timing and cohort to the strict more-than-60-day baseline.

#### Scenario: Count eligible early warnings once per customer

- **GIVEN** a positive-outcome customer has two high-risk validation cutoffs at or before 60 days of inactivity, and another positive-outcome customer is first warned after 60 days
- **WHEN** the report compares early warnings with the baseline
- **THEN** the first customer counts once for the model and the second does not count as an early warning
- **AND** the baseline checks the same cutoffs and does not fire at 60 days

#### Scenario: Report precision and coverage with their denominators

- **GIVEN** validation includes correct and incorrect high-risk predictions and positive rows outside the high band
- **WHEN** the high band is evaluated
- **THEN** the report divides high-risk true positives by all high-risk rows for precision and by all positive rows for coverage
- **AND** it distinguishes row counts from distinct-customer early warnings and identifies the limits of the observed positive sample

### Requirement: Export a portable model and reproduce its scores

The versioned JSON artifact SHALL contain the training date, ordered columns, numerical centers and scales, categorical vocabularies, coefficients, intercept, and risk thresholds. It MUST contain no customer records or identifiers. Offline and runtime scoring SHALL use the same DATA-05 feature semantics and preprocessing. Missing numeric values SHALL use the training center, and missing or unseen categorical values SHALL map to `desconhecido`. Runtime scoring MUST operate with the exported model without invoking Python.

#### Scenario: Inspect a completed model export

- **GIVEN** training completed using synthetic dataset rows with the required fields
- **WHEN** the model is exported
- **THEN** the JSON includes all required metadata, preprocessing values, coefficients in feature order, intercept, and thresholds, with no training rows or customer identifiers

#### Scenario: Reproduce Python's results on three synthetic examples

- **GIVEN** three synthetic feature rows scored by Python for the same artifact, including observed zeros, empty numerics or categorical values, and unseen categories
- **WHEN** TypeScript applies the exported model to those rows
- **THEN** all three probabilities match within floating-point tolerance and all three bands match exactly
- **AND** observed zero remains a numeric value while missing numeric values standardize to zero

#### Scenario: Apply the DATA-05 as-of feature rules

- **GIVEN** receivables from both sources, a title issued after the Recife cutoff, and a current status-like segment
- **WHEN** the customer is scored at that cutoff
- **THEN** their features match the DATA-05 as-of purchase and payment rules, ignore the later title and any orders-placed metric, and map the status-like segment to `desconhecido`

### Requirement: Limit the spreadsheet contribution to overdue receivables

The spreadsheet payment limit SHALL be the latest dated payment among all receivables of spreadsheet origin in the database. A spreadsheet receivable SHALL contribute to `valorVencidoCentavos` only if it meets the existing as-of conditions and its due date is on or before that limit. When no dated spreadsheet payment exists, spreadsheet receivables MUST contribute zero to the overdue balance. ERP receivables SHALL continue to use the existing as-of conditions.

#### Scenario: Count a spreadsheet receivable due before the payment limit

- **GIVEN** a spreadsheet receivable issued by the snapshot cutoff and unpaid as of that cutoff, with a due date before both the spreadsheet payment limit and the snapshot cutoff
- **WHEN** the overdue balance is calculated
- **THEN** the receivable contributes its full amount in cents

#### Scenario: Count a spreadsheet receivable due on the payment limit

- **GIVEN** a spreadsheet receivable issued by the snapshot cutoff and unpaid as of that cutoff, with a due date equal to the spreadsheet payment limit and before the snapshot cutoff
- **WHEN** the overdue balance is calculated
- **THEN** the receivable contributes its full amount in cents

#### Scenario: Exclude a spreadsheet receivable due after the payment limit

- **GIVEN** a spreadsheet receivable issued by the snapshot cutoff and unpaid as of that cutoff, with a due date after the spreadsheet payment limit and before the snapshot cutoff
- **WHEN** the overdue balance is calculated
- **THEN** the receivable contributes zero cents

#### Scenario: Exclude spreadsheet receivables without any dated spreadsheet payment

- **GIVEN** no spreadsheet receivable has a dated payment and a spreadsheet receivable was issued by the snapshot cutoff and due before it
- **WHEN** the overdue balance is calculated
- **THEN** the receivable contributes zero cents

#### Scenario: Count an overdue ERP receivable after the spreadsheet payment limit

- **GIVEN** an ERP receivable issued by the snapshot cutoff and unpaid as of that cutoff, with a due date after the spreadsheet payment limit and before the snapshot cutoff
- **WHEN** the overdue balance is calculated
- **THEN** the receivable contributes its full amount in cents

### Requirement: Explain each modeled risk in plain language

A modeled risk SHALL have a Portuguese reason based on its largest applicable positive contribution. Contributions MUST reflect the exported coefficient times the value used by the model. A reason that contradicts the customer's observed data MUST be skipped in favor of the next contribution. The following phrases SHALL be used for the listed features when they supply the reason.

| Feature                                           | Reason                                                    |
| ------------------------------------------------- | --------------------------------------------------------- |
| `diasDesdeUltimaCompra`                           | “Está há {n} dias sem comprar.”                           |
| `variacaoFaturamentoPct`                          | “Comprou {p}% menos nos últimos 3 meses.”                 |
| `compras90Dias`                                   | “Fez {n} pedido(s) nos últimos 90 dias.”                  |
| `intervaloMedioDias`                              | “Costuma comprar a cada {n} dias, e já passou disso.”     |
| `valorVencidoCentavos`                            | “Tem {R$} em títulos vencidos.”                           |
| `percentualTitulosPagosComAtraso`                 | “Pagou {p}% dos títulos com atraso no último ano.”        |
| Other features or no usable positive contribution | “Risco calculado pelo histórico de compras e pagamentos.” |

#### Scenario: Render each supported reason

- **GIVEN** a synthetic case for each listed feature whose leading contribution supports its phrase
- **WHEN** the reason is selected
- **THEN** each case returns its corresponding sentence with the observed count, interval, percentage, or Brazilian currency amount

#### Scenario: Skip a contradictory leading reason

- **GIVEN** the leading contribution is revenue variation with a positive observed change and the next contribution supports a valid reason
- **WHEN** the reason is selected
- **THEN** the result uses the next applicable reason and does not claim the customer bought less

#### Scenario: Use the generic reason when no specific reason applies

- **GIVEN** the leading applicable feature has no specific phrase or no positive contribution supports a reason
- **WHEN** the reason is selected
- **THEN** the result is “Risco calculado pelo histórico de compras e pagamentos.”

### Requirement: Publish one complete calculation for all active customers

A due calculation SHALL use today's business date in America/Recife. It MUST append one `RiscoChurn` row per `ATIVO` customer in a single transaction, with the same actual execution timestamp `calculadoEm`, probability in `[0, 1]`, band, main reason, and model version. The batch SHALL start with empty contact fields and MUST preserve earlier risk and contact rows. Failed writes MUST leave the previous calculation intact.

Pending the PM's confirmation, a customer who has never purchased SHALL receive `BAIXO`, probability 0, and “Ainda não há compras para calcular o risco.” A customer with at least 90 days since the last purchase SHALL receive `ALTO`, probability 1, and “Está há {n} dias sem comprar.” The 90-day rule applies across all segments pending question 18.

#### Scenario: Publish a batch with a shared actual timestamp

- **GIVEN** eligible source coverage, an active portfolio, a blocked customer, and a same-day seed calculation at midnight
- **WHEN** a due calculation completes at a later time on that date
- **THEN** exactly one new row exists per active customer and none for the blocked customer
- **AND** all new rows use the same real execution timestamp, record the applied model version, start with no contact, and leave the earlier rows intact

#### Scenario: Score active customers outside the trained population

- **GIVEN** one active customer has no purchases, another last purchased exactly 90 days ago, and a third last purchased more than 90 days ago
- **WHEN** a due calculation completes
- **THEN** the first receives the specified low-risk result and the others receive the high-risk result with their actual inactivity counts

#### Scenario: Keep the preceding calculation after a failed batch

- **GIVEN** a previous complete calculation and an error or a `(clienteId, calculadoEm)` collision while writing a new one
- **WHEN** the new calculation ends
- **THEN** no partial new rows are visible, the prior calculation and contact history are preserved, and the next due attempt can retry

### Requirement: Check source readiness before publishing risk

The scheduled and manual paths MUST require a completed historical load and a successful full ERP receivable synchronization with zero pending rows and errors. A finished partial receivable synchronization with unresolved rows after that baseline MUST block a new calculation until another successful full run establishes coverage. When readiness fails, the calculation SHALL keep the preceding batch and report the reason without customer data.

Known limitation. An unresolved partial sync or a failed sync that wrote receivables leaves the previous batch in place and logs the skip reason until another full sync succeeds. The current sync has no operator action to request a full run on an existing database. Adding that action is a separate task for the PM to consider.

#### Scenario: Refuse scoring without complete source coverage

- **GIVEN** the historical load is absent or unfinished, or no successful full receivable synchronization exists
- **WHEN** the scheduled job or operator attempts a calculation
- **THEN** no risk rows are written and the reason identifies the missing prerequisite without exposing customer data

#### Scenario: An incremental success cannot resolve an incomplete baseline

- **GIVEN** a successful full receivable synchronization followed by a partial run with unresolved rows and a successful incremental run
- **WHEN** the calculation is attempted
- **THEN** the previous calculation remains intact and no new batch is published
- **AND** a later successful full synchronization allows a due calculation

#### Scenario: Do not publish during a receivable sync

- **GIVEN** a receivable sync is in progress or its run records change while the source is being read
- **WHEN** the scheduled job or operator attempts a due calculation
- **THEN** no new risk rows are written and the preceding batch stays visible

#### Scenario: Keep previous risk after a receivable sync fails after writing pages

- **GIVEN** a failed receivable synchronization after the full baseline wrote some rows, or a terminated run was marked interrupted with unknown progress
- **WHEN** the calculation is attempted
- **THEN** it keeps the preceding batch until a new successful full receivable sync establishes coverage

### Requirement: Keep scheduled and manual calculations on one cadence

The application SHALL attempt a calculation at startup and once every 24 hours. `pnpm data:churn-score` SHALL attempt it once using the same readiness and freshness rules. A calculation MUST skip when a committed non-seed result is less than six elapsed days old. Seed results MUST be ignored for freshness. Concurrent processes MUST produce at most one calculation when they start from the same due state.

#### Scenario: Skip a restart or manual rerun during the same freshness period

- **GIVEN** a complete non-seed calculation less than six days old
- **WHEN** the server restarts or the operator runs `pnpm data:churn-score`
- **THEN** no new rows are written

#### Scenario: A seed result does not delay the first real calculation

- **GIVEN** all source prerequisites are ready and only `versaoModelo = "seed"` rows exist
- **WHEN** the operator runs `pnpm data:churn-score`
- **THEN** the command publishes one complete scored batch

#### Scenario: Recalculate between six and seven days with restarts

- **GIVEN** a completed calculation, ready sources, and daily attempts with a server restart before the six-day boundary
- **WHEN** the first startup or daily attempt reaches or passes that boundary
- **THEN** the next calculation completes between six and seven days after the preceding one

#### Scenario: Concurrent attempts publish at most one complete batch

- **GIVEN** a calculation is due and two processes attempt it using the same database
- **WHEN** the attempts finish
- **THEN** one complete batch is appended and the other attempt sees it as recent and adds no rows
