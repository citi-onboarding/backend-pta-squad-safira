# Design for churn-risk scoring

## Context

DATA-05 already exports leakage-aware monthly snapshots and documents their feature definitions and temporal split. The portal already stores `RiscoChurn` and publishes the S3T05 contract for the latest calculation. The implementation will connect those two surfaces while preserving the existing consumers and database schema. [Proposal](proposal.md) · [DATA-05 feature guide](../../../docs/data/churn-variaveis.md) · [S3T05 contract](../add-churn-risk-list/specs/churn-risk-list/spec.md)

## Goals / Non-Goals

- Reproduce the offline model score in TypeScript with the same feature values, preprocessing, and risk thresholds.
- Publish a complete dated calculation through the scheduled job or the operator command. Reuse the DATA-05 feature calculations and ERP sync.
- Keep consumer UI work and automatic model training outside this change.

## Decisions

### Train offline in Python 3.12

Use Python 3.12 in `ml/churn/` with exact versions of pandas, NumPy, scikit-learn, and pytest in `requirements.txt`. Create the isolated environment with `python3.12 -m venv ml/churn/.venv` and document setup, training, and testing in the local README. Add `ml/churn/.venv/`, `__pycache__/`, and `.pytest_cache/` to the ignore rules during Green. TypeScript stays responsible for dataset generation and serving scores. Run pytest locally and record its result separately from the Node gates.

Use logistic regression with `class_weight="balanced"` to account for the small positive class and explain a score through the model's own feature contributions. Consider a different model only if the validation shows a clear gain and the report records the evidence and how the risk explanation is preserved. Exclude `clienteId`, `dataCorte`, `regraMaisDe60Dias`, and `rotulo` from the predictors. Keep the identifier for counting distinct customers, the cutoff for the split, the baseline for comparison, and the label for the training target and evaluation.

### Fit and apply identical preprocessing

- Treat a blank or whitespace-only numeric CSV cell and a missing numerical feature in TypeScript as missing. Keep an observed zero as zero. Fit each center and population standard deviation on the observed training values. Replace a missing value with the fitted center and then standardize it to zero. Use a scale of 1 for a constant column and center 0 and scale 1 if the entire training column is missing. The training mean represents an absent observation without implying a zero amount or gap. Using the exported centers and scales in TypeScript keeps this rule identical in both runtimes.
- One-hot encode the current `segmento` and `uf`, following ADR-0006. The CSV and `modelCategory` in `score.ts` share `normalizeSegment` from `src/shared/churn/churn-features.ts`. It trims and lowercases the segment and maps missing, blank, and status-like values to `desconhecido`. Preserve the CSV's escaping of spreadsheet formula prefixes when forming model categories. Map unseen categories to `desconhecido` at scoring time. Learn the other categories from the training rows only.
- Match the DATA-05 CSV's two-decimal representation of `variacaoFaturamentoPct` for model input. Keep the other numeric feature precision from DATA-05. Feed three synthetic reference rows through both runtimes, including missing and unseen values, and compare probabilities within floating-point tolerance and bands exactly. Use the original observed values when choosing and rendering the reason.

### Apply the RN-18 loss rule by segment

DistriLux answered question 18 with a loss limit of 180 days for construction segments and 90 days for other customers, including unknown segments. The dataset and score use `diasSemComprarParaAlerta` directly from the original #62 implementation in `src/shared/churn/churn-window.ts`, as delivered. It matches the prefix `constru` after trimming and without regard to case, including `Construtora Civil` and `Construção`. Dataset cutoff generation and the published PRD reference counts use the regular window from the same source.

`train.py` shall use its own Python function with the same trim, case-insensitive prefix, and default behavior for early-warning validation. A pytest case for that function and a Vitest case for `diasSemComprarParaAlerta` shall check the expected days from the same synthetic examples in `src/shared/churn/segment-loss-days.examples.json`: 180 for `Construtora Civil`, `Construção`, and `CONSTRUTORA` with surrounding spaces, and 90 for `Varejo` and the empty string. Once both implementations use the rule, remove the temporary `churnLossDays` delegator and the legacy `constructionSegment`, `constructionLossDays`, and `defaultLossDays` fields from `churn-policy.json`.

The dataset shall require source coverage through the cutoff plus the customer's full segment window, as in #62. Within those eligible cutoffs, include customers with a purchase on or before the cutoff and recency below their segment limit. Set the loss deadline to the last purchase plus the segment limit. A purchase on or before the deadline and within the applicable label observation period establishes label 0. A deadline within that period without such a purchase establishes label 1. Report source coverage exclusions and unresolved training outcomes in the aggregate per-partition exclusion counts.

### Validate on separated monthly cutoffs

Train on 2025-07-31 through 2026-03-31. Hold out 2026-04-30 and 2026-05-31 from both sets. Validate on 2026-06-30, 2026-07-31, and 2026-08-31. Bound observation for training labels by 2026-06-29, or the end of source coverage if earlier, so no training outcome depends on data from the validation period. A qualifying purchase observed by that date gives label 0. If the loss deadline is later and no qualifying purchase was observed by that date, exclude the row and count it in the training exclusions. Outside training, use the end of source coverage for labeling. Imputation, scaling, category vocabulary, and coefficients are fitted from training only.

For US-026 criterion 2, count distinct customers with a positive validation label and then those warned at least once as `ALTO` at least 30 days before their segment's loss deadline. This includes recency through day 60 for the 90-day rule and through day 150 for `Construtora`. Compare `regraMaisDe60Dias` on the same cohort and cutoffs because the S3T06 card uses the existing rule as the benchmark. The strict greater-than-60 flag can be early for `Construtora`. Report its ordinary validation performance as well. For high-risk precision and coverage, report the positive `ALTO` predictions over all `ALTO` predictions, and the positive `ALTO` predictions over all positive validation rows, with their denominators. Keep these row-based metrics separate from the distinct-customer early-warning counts. Record outcomes with empty denominators as unavailable.

Choose the global high and medium cutoffs using the validation results. Record the precision and coverage trade-off and the observed counts before publishing `docs/data/churn-modelo.md`. Scores at or above the high threshold are `ALTO`. Scores at or above the medium threshold and below the high threshold are `MEDIO`. Lower scores are `BAIXO`. The DATA-05 reference had 16 positive validation rows. Report the measured split on the regenerated data, keep the small positive sample explicit, and make no claim of improvement unless the comparison shows it. Report aggregate evaluation by current segment when the sample supports it.

The December 9 export includes 41 distinct construction customers across all partitions. The 111 construction rows included in the December 8 validation lack full 180-day follow-up in the current source and are excluded under #62. The resulting validation has 211 rows with 16 positive outcomes, all in the regular and unknown cohort. Construction validation metrics are unavailable for this retrain. See the [aggregate validation report](../../../docs/data/churn-modelo.md).

### Export parameters and reuse features in TypeScript

Export `src/shared/churn/churn-model.json` with the model version and training date, ordered input and encoded columns, means, standard deviations used as scales, categorical vocabularies, coefficients, intercept, and thresholds. Preserve the positional correspondence between encoded columns and coefficients so `score.ts` can reproduce the probability and band. The artifact carries model parameters and business categories, with no customer identifiers, source rows, or per-customer predictions. This keeps the production server independent of Python.

Move the reusable pure feature functions from `scripts/data/build-churn-dataset.ts` into `src/shared/churn/churn-features.ts` with `git mv` and reuse them in both the dataset and the scorer. Keep the monthly export and label construction in DATA-05. Runtime scoring uses today's Recife business date from `businessDate` as the feature cutoff. Group billed purchases through `Titulo` by customer and order, with the DATA-05 as-of issue and payment dates. The sales metric from question 16, `vendasCentavos`, and dashboard `ordersPlaced` use a different event and stay out of the churn calculation.

### Bound the overdue balance by observed spreadsheet payments

Read `MAX(pagamento)` from all `Titulo` rows with `origem = PLANILHA` in `churn-source.ts`. Use one database-wide date per source read for both scoring and dataset generation. The maximum is independent of the customers selected and their snapshot cutoffs. It records the last observed spreadsheet payment. `CARGA_HISTORICO.terminouEm` records when the import ran and can advance when the same spreadsheet is reloaded.

For each cutoff, use the earlier of the maximum payment date minus seven calendar days and the cutoff date. The PM reports that 90% of spreadsheet receivables are paid within seven days. The cap keeps a future-dated payment entry from silently disabling the due-date restriction. The scoring calculation logs the effective limit using only the date.

In `churn-features.ts`, apply this inclusive due-date limit only to `valorVencidoCentavos` for spreadsheet titles. With no dated spreadsheet payment, exclude spreadsheet titles from the overdue balance. `churnReceivableSelect` and `ChurnReceivable` carry `status` to `paymentFeatures`. An undated `PAGO` title is treated as settled, consistent with `available-credit.ts`, and contributes to neither the overdue balance nor the delay metrics. Keep the as-of issue, due, and payment checks for the remaining titles.

After the settled-title and segment normalization changes, regenerate the private CSV and run `train.py` to publish `churn-model.json` and `docs/data/churn-modelo.md`. The generated report records the split, comparison with the 60-day rule, thresholds, and limitations. The change summary describes the dataset rule changes from the PM review and compares the updated results with the previous training run. [Change summary](../../../docs/changes/score-churn-risk.md)

Use `addDays` from `src/shared/credit/business-date.ts` for calendar arithmetic in scoring and dataset export.

### Explain scores using the model contribution

Rank positive contributions by coefficient times standardized numeric value or encoded categorical value. Use the exported column order for ties. Render the first applicable phrase from the [reason contract](specs/churn-risk-scoring/spec.md). A candidate that would contradict the observed value or needs a missing value is skipped. For example, a positive or zero revenue change cannot yield the lower-revenue phrase, and an elapsed time at or below the typical interval cannot yield the exceeded-interval phrase. An unmapped contribution or the absence of a usable positive contribution uses the generic reason. Format the observed values for the Portuguese text, including converting integer cents for display.

### Gate and publish a complete calculation

`recalculateChurnRisk()` uses a service and repository in `src/modules/churn/`. A finished `CARGA_HISTORICO` with `SUCESSO` or `PARCIAL` establishes that history was loaded. Require a finished `COMPLETA` receivable run with `SUCESSO`, zero pending rows, and zero errors. `readChurnCoverageRuns` shall use a subquery to read receivable runs from the start of that latest successful full run, and check only for the existence of a completed history load. When no full baseline exists, readiness reports `missing-full-receivable-sync` once the history prerequisite is met.

ERP sync commits receivables page by page. A later `FALHA` that may have written data (`EXECUCAO_INTERROMPIDA` or `itensAlterados > 0`) or a finished `PARCIAL` with unresolved rows blocks scoring only until a clean receivable `SUCESSO` starts at or after that run's finish. A clean success has zero pending rows and errors and may be incremental. Keep the preceding batch while any such run is unresolved.

`checkChurnCoverage(runs, options?)` shall apply the B1 recovery rule on every call. Only `churn.service.ts` passes `{ now }`, using the same instant as the weekly calculation for both scheduled and manual attempts. With `now`, a receivable `EM_ANDAMENTO` is abandoned only when `iniciouEm < now - ABANDONED_AFTER_MS`, matching ERP synchronization. A run that started 30 minutes ago or more recently still blocks scoring as `receivable-sync-in-progress`; an abandoned run still marked `EM_ANDAMENTO` blocks it as `interrupted-receivable-sync`, because it may have written pages and only the next synchronization marks it as `FALHA`. A clean receivable success that finished more than 24 hours before `now` yields `stale-receivable-sync`. The existing call in `run-churn-dataset.ts` omits options. For export, a run marked `EM_ANDAMENTO` remains blocking at any age and a clean success can satisfy coverage regardless of its age.

Move the existing 30-minute `ABANDONED_AFTER_MS` to `src/shared/sync/sync-run-timeouts.ts` so the shared churn coverage check and the sync module can both import it within the allowed dependency direction. In `src/modules/sync/sync.repository.ts`, only the import source shall change. Record the move and the preserved synchronization behavior in the PR.

Skip while a receivable sync is active and verify the sync records again after reading the scoring source. Discard the read if a sync began or changed during it. Log readiness skips without customer data.

Use a churn-specific `pg_advisory_xact_lock` key distinct from `SYNC_LOCK_KEY`, following the transaction-level coordination pattern in ADR-0003. The scheduled and manual paths acquire it in the same transaction as the freshness check and inserts. Read freshness after acquiring the lock so a waiting process can see the completed batch before deciding whether to write. The separate key leaves ERP synchronization's coordination independent.

Capture one real execution instant for `calculadoEm` and use it for every row. Derive the Recife calendar cutoff separately from that instant. The S3T05 list filters on the largest `calculadoEm`, so one timestamp makes the newest batch visible as a whole. The S3T05 seed uses midnight and the database key is `(clienteId, calculadoEm)`. Using the actual time avoids a same-day collision that truncating to midnight would cause. If any insert nevertheless collides or fails, roll back the entire calculation, preserve the previous batch, and let the next daily attempt retry. Initialize contact fields to null in each new row and leave existing contact history available to FRONT-10.

Publish one new row for each `ATIVO` customer. A customer with no purchase receives `BAIXO`, probability 0, and “Ainda não há compras para calcular o risco.” At or above the segment limit, assign `ALTO` directly with probability 1 and “Está há {n} dias sem comprar.” Construction customers at 90 through 179 days remain eligible for model scoring.

For FRONT-10, an alert opens a portfolio review. The salesperson marks a customer as lost.

### Check daily for a due calculation

Move `src/modules/sync/sync.schedule.ts` to `src/shared/schedule/start-schedule.ts` and give its existing scheduler a generic name. Preserve the hourly ERP sync and its shutdown behavior. In `create-app.ts`, enable churn through a separate optional schedule supplied by `server.ts`, with the initial attempt on startup and a 24-hour interval. App tests omit the option. The server waits for both jobs on normal shutdown.

`startSchedule` shall accept optional retry settings `{ delayMs, maxAttempts, shouldRetry(result) }`. The churn schedule shall retry only `receivable-sync-in-progress` and `receivable-sync-changed`, five minutes after each eligible skip, with up to six retries after the initial attempt. A success or any other result ends the retry sequence. `stop()` shall cancel a pending retry. ERP sync omits the option.

Skip when the latest committed non-seed calculation is less than six elapsed days old. Exclude `versaoModelo = "seed"` from freshness using a shared seed marker agreed with S3T05. The current branch contains the S3T05 read contract, and its risk seed is planned in the S3T05 implementation. Use synthetic seed rows in tests and share the marker with that producer. Startup checks let a restarted service resume promptly. Checking every day once the six-day boundary is reached gives a six-to-seven-day cadence while the service and data are available. Waiting seven days on an in-memory timer could push a calculation toward fourteen days after a restart and break RN-20.

### Expose the operator command and record approvals

`pnpm data:churn-score` calls `recalculateChurnRisk` once through `scripts/data/run-churn-score.ts`. It observes the same readiness checks, freshness rule, and database lock as scheduled runs. Both the scheduled `onError` in `create-app.ts` and the operator command's catch shall log `{ err: loggableError(error) }` with safe error details. Importing the function from `src/modules/churn/` into a script is a new architecture exception. Obtain approval for the import and record the rename requested by the PM in the PR. [ADR-0010](../../../docs/adr/0010-churn-operator-command-boundary.md)

Use F26 from the DocuData functionality field. The card header says F26 and the body says F10. Record that discrepancy in the PR. Submit one PR against `develop` from `feat/churnRiskScore`. The change touches the sync schedule under CODEOWNERS and requires critical review by the peer first, then the PM after peer approval.

## Risks / Trade-offs

- A small positive cohort makes precision, coverage, and threshold estimates sensitive to a few customers. Report the denominators and any short early feature windows. The validation set also selects the thresholds, so the reported metrics are validation estimates.
- Current customer attributes and current versions of old receivables can differ from what was available at historical cutoffs. Carry the DATA-05 limitations into the model report and qualify comparisons by segment.
- The latest recorded spreadsheet payment is evidence of coverage through that date, with possible gaps in the settlement history. Legacy titles can still have stale settlement data. Reloading the spreadsheet with up-to-date settlements for the legacy titles would make this rule unnecessary.
- Recent purchase features still reflect the history observable through the available receivables. Their distribution can differ from the training period and still affect scores after the overdue balance correction.
- The six-to-seven-day cadence depends on a running service and ready data. During an outage or incomplete coverage, retain the last complete calculation and report why the attempt did not produce a batch.

## Migration Plan

Use the existing schema. Prepare a disposable database and reconcile the real legacy history and ERP receivables before training. Deploy the versioned JSON with the TypeScript scorer. When coverage is ready, the operator can run the first calculation manually or let a scheduled attempt publish it. Rollback can restore the previous application and model artifact while keeping complete risk batches and contact history.

## Open Questions

- The new script-to-module import requires approval from the PM in the PR.
- Can the PM obtain an updated spreadsheet with settlements for the legacy titles so the history can be reloaded?
- How does the PM want to assess the remaining drift in recent purchase features once the overdue balance is corrected?
