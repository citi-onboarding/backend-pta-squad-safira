# Churn model validation (DATA-06)

Model `churn-logreg-2026-12-09-a13c373498ac` was trained on 2026-12-09 with balanced logistic regression using the `liblinear` solver.

This retrain uses the segment loss window and full follow-up requirement from #62, excludes undated `PAGO` receivables from overdue balances and delay metrics, and normalizes segment categories consistently in the CSV and score.

## Temporal split

| Partition  | Monthly cutoffs          | Cutoffs | Rows | Positive labels | Incomplete outcomes excluded |
| ---------- | ------------------------ | ------: | ---: | --------------: | ---------------------------: |
| Training   | 2025-07-31 to 2026-03-31 |       9 | 1022 |              57 |                            1 |
| Excluded   | 2026-04-30, 2026-05-31   |       2 |  221 |              13 |                            0 |
| Validation | 2026-06-30 to 2026-08-31 |       3 |  211 |              16 |                          111 |

Training label observation ends by 2026-06-29 so no training outcome depends on data from the validation period. Preprocessing and model fitting use the training partition.

The export contains 1,454 rows across 14 cutoffs, compared with 1,565 rows in the previous export. The source covered 2025-01-02 through 2026-12-07. The three validation cutoffs each require 180 days of subsequent coverage for construction, so the export excluded all 111 construction validation rows for incomplete follow-up. Training and excluded-partition row and label counts match the previous export.

| Cutoff     | Rows | Positive labels |
| ---------- | ---: | --------------: |
| 2025-07-31 |  117 |               9 |
| 2025-08-31 |  115 |               7 |
| 2025-09-30 |  116 |               5 |
| 2025-10-31 |  114 |               5 |
| 2025-11-30 |  113 |               5 |
| 2025-12-31 |  114 |               7 |
| 2026-01-31 |  111 |               6 |
| 2026-02-28 |  111 |               6 |
| 2026-03-31 |  111 |               7 |
| 2026-04-30 |  111 |               7 |
| 2026-05-31 |  110 |               6 |
| 2026-06-30 |   70 |               5 |
| 2026-07-31 |   69 |               6 |
| 2026-08-31 |   72 |               5 |

## Early warning and high-risk performance

An early warning counts a distinct customer once at a positive validation cutoff that precedes loss by at least 30 days. That includes day 60 for regular and unknown segments and day 150 for construction. S3T06 requires the strict more-than-60-day baseline, which can warn early for construction. Precision and coverage use validation rows.

Both models use the same split and fitting and threshold selection procedures. The comparison model omits state and uses its own validation thresholds.

| Cohort              | Method                      | Customers warned at least 30 days early | Positive flagged rows |    Precision |     Coverage |
| ------------------- | --------------------------- | --------------------------------------: | --------------------: | -----------: | -----------: |
| All                 | Model at ALTO               |                                     3/7 |                     8 | 8/19 (42.1%) | 8/16 (50.0%) |
| All                 | `regraMaisDe60Dias`         |                                     0/7 |                     5 | 5/13 (38.5%) | 5/16 (31.2%) |
| All                 | Model without state at ALTO |                                     3/7 |                     8 | 8/21 (38.1%) | 8/16 (50.0%) |
| Regular and unknown | Model at ALTO               |                                     3/7 |                     8 | 8/19 (42.1%) | 8/16 (50.0%) |
| Regular and unknown | `regraMaisDe60Dias`         |                                     0/7 |                     5 | 5/13 (38.5%) | 5/16 (31.2%) |
| Regular and unknown | Model without state at ALTO |                                     3/7 |                     8 | 8/21 (38.1%) | 8/16 (50.0%) |
| Construtora         | Model at ALTO               |                                     0/0 |                     0 |  Unavailable |  Unavailable |
| Construtora         | `regraMaisDe60Dias`         |                                     0/0 |                     0 |  Unavailable |  Unavailable |
| Construtora         | Model without state at ALTO |                                     0/0 |                     0 |  Unavailable |  Unavailable |

The dataset includes 41 distinct construction customers across all partitions. Construction validation metrics are unavailable because none of its rows had complete follow-up.

### Comparison with the previous validation

| Measure                                      | December 8 training | December 9 training |
| -------------------------------------------- | ------------------: | ------------------: |
| Validation rows                              |                 322 |                 211 |
| Positive validation rows                     |                  19 |                  16 |
| Customers with a positive validation outcome |                   8 |                   7 |
| Model early warnings                         |                 4/8 |                 3/7 |
| 60-day rule early warnings                   |                 1/8 |                 0/7 |
| ALTO precision                               |       11/22 (50.0%) |        8/19 (42.1%) |
| ALTO coverage                                |       11/19 (57.9%) |        8/16 (50.0%) |
| 60-day rule precision                        |        8/16 (50.0%) |        5/13 (38.5%) |
| 60-day rule coverage                         |        8/19 (42.1%) |        5/16 (31.2%) |

The previous aggregate included 111 construction rows with three positive outcomes from one customer. Within the regular and unknown cohort, the model and 60-day rule each have the same precision, coverage, and early-warning counts in both runs.

## Risk bands

| Band  | Validation rule                                                      | Rows |
| ----- | -------------------------------------------------------------------- | ---: |
| ALTO  | Probability at least 0.7503834304458628                              |   19 |
| MEDIO | Probability at least 0.6367624892014632 and below the ALTO threshold |   13 |
| BAIXO | Probability below 0.6367624892014632                                 |  179 |

Threshold candidates are midpoints between validation scores, with 0 and 1 as the outer boundaries. ALTO uses the best F1 among candidates with an early warning when available. Ties favor more early warnings, then the higher threshold. The lower threshold maximizes F2 for MEDIO plus ALTO to favor coverage, with ties favoring the higher threshold. When ALTO already uses the lowest candidate, the lower threshold is halfway from zero to ALTO.

Both thresholds match the previous model to four decimal places. Including MEDIO yields precision of 10/32 (31.2%) and coverage of 10/16 (62.5%).

## Largest coefficients by absolute value

| Encoded feature        | Signed coefficient |
| ---------------------- | -----------------: |
| `segmento=construtora` |          -2.136631 |
| `uf=PB`                |          -1.703925 |
| `uf=PE`                |          -1.521938 |

## Limitations

- Validation contains 16 positive rows from 7 distinct customers. Individual outcomes can materially change the aggregate metrics. The sample is too small to report reliable metrics by segment.
- The same validation cutoffs select the thresholds and measure performance. These are validation estimates.
- The balanced model's probabilities are uncalibrated. Use them to rank risk and assign bands. Display the band instead of a percentage chance. In validation, 8/19 (42.1%) of ALTO rows had a positive outcome.
- State indicators account for 2 of the three largest coefficients by absolute value. The history has few customers per state, so these weights may be unstable in new data. State coefficients have no specific reason phrase.
- Early cutoffs may have less than 365 days of history. Current registration attributes and current versions of old receivables can differ from historical values.
- The evaluation covers labeled cutoffs with a prior purchase and recency below the applicable segment loss limit. All current validation rows are regular or unknown. Assessing construction will require coverage through the full 180-day horizon after each validation cutoff.

## Why the model was not tuned further

Validation has 7 distinct customers with a positive outcome. Selecting a variant from those results would be too sensitive to chance, and the card requires a clear gain to justify a different model. The published logistic regression stays simple and explainable. Retrain it manually when more history is available.

## Operator calculation with the December 8 model

The scorer published **103 rows** for 103 distinct active customers at `2026-12-09T01:13:13.284Z` with a Recife cutoff of 2026-12-08. The calculation logged 2026-10-29 as the effective spreadsheet payment limit. All seven previous batch timestamps, covering 721 rows, were restored after the run.

| Segment             | Scoring source           | ALTO | MEDIO | BAIXO |
| ------------------- | ------------------------ | ---: | ----: | ----: |
| Regular and unknown | Model                    |   16 |     7 |    45 |
| Regular and unknown | Direct 90-day loss rule  |    1 |     0 |     0 |
| Regular and unknown | No-purchase rule         |    0 |     0 |     0 |
| Construtora         | Model                    |    2 |     1 |    30 |
| Construtora         | Direct 180-day loss rule |    1 |     0 |     0 |
| Construtora         | No-purchase rule         |    0 |     0 |     0 |
| Total               | All sources              |   20 |     8 |    75 |
