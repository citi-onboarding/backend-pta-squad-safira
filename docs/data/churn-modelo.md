# Churn model validation (DATA-06)

Model `churn-logreg-2026-12-08-6a77ff380b36` was trained on 2026-12-08 with balanced logistic regression using the `liblinear` solver.

## Temporal split

| Partition  | Monthly cutoffs          | Cutoffs | Rows | Positive labels | Incomplete outcomes excluded |
| ---------- | ------------------------ | ------: | ---: | --------------: | ---------------------------: |
| Training   | 2025-07-31 to 2026-03-31 |       9 | 1022 |              57 |                            1 |
| Excluded   | 2026-04-30, 2026-05-31   |       2 |  221 |              13 |                            0 |
| Validation | 2026-06-30 to 2026-08-31 |       3 |  322 |              19 |                            0 |

Training label observation ends by 2026-06-29 so no training outcome depends on data from the validation period. Preprocessing and model fitting use the training partition.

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
| 2026-06-30 |  107 |               6 |
| 2026-07-31 |  106 |               7 |
| 2026-08-31 |  109 |               6 |

## Dataset comparison

The previous dataset had 38 distinct construction customers. The regenerated dataset has 41 after admitting construction customers at 90 through 179 days of recency.

The regenerated CSV has 1,565 rows compared with 1,548 previously. Eighteen rows were added, one was excluded for incomplete follow-up, and six labels changed from 1 to 0. All differences are in construction rows. Feature values and `regraMaisDe60Dias` match on all 1,547 common rows.

## Early warning and high-risk performance

An early warning counts a distinct customer once at a positive validation cutoff that precedes loss by at least 30 days. That includes day 60 for regular and unknown segments and day 150 for construction. S3T06 requires the strict more-than-60-day baseline, which can warn early for construction. Precision and coverage use validation rows.

Both models use the same split and fitting and threshold selection procedures. The comparison model omits state and uses its own validation thresholds.

| Cohort              | Method                      | Customers warned at least 30 days early | Positive flagged rows |     Precision |      Coverage |
| ------------------- | --------------------------- | --------------------------------------: | --------------------: | ------------: | ------------: |
| All                 | Model at ALTO               |                                     4/8 |                    11 | 11/22 (50.0%) | 11/19 (57.9%) |
| All                 | `regraMaisDe60Dias`         |                                     1/8 |                     8 |  8/16 (50.0%) |  8/19 (42.1%) |
| All                 | Model without state at ALTO |                                     4/8 |                    11 | 11/24 (45.8%) | 11/19 (57.9%) |
| Regular and unknown | Model at ALTO               |                                     3/7 |                     8 |  8/19 (42.1%) |  8/16 (50.0%) |
| Regular and unknown | `regraMaisDe60Dias`         |                                     0/7 |                     5 |  5/13 (38.5%) |  5/16 (31.2%) |
| Regular and unknown | Model without state at ALTO |                                     3/7 |                     8 |  8/21 (38.1%) |  8/16 (50.0%) |
| Construtora         | Model at ALTO               |                                     1/1 |                     3 |  3/3 (100.0%) |  3/3 (100.0%) |
| Construtora         | `regraMaisDe60Dias`         |                                     1/1 |                     3 |  3/3 (100.0%) |  3/3 (100.0%) |
| Construtora         | Model without state at ALTO |                                     1/1 |                     3 |  3/3 (100.0%) |  3/3 (100.0%) |

Construction validation has 111 labelable rows and 3 positives. The distinct customer count among those positives is 1.

## Risk bands

| Band  | Validation rule                                                      | Rows |
| ----- | -------------------------------------------------------------------- | ---: |
| ALTO  | Probability at least 0.7503834304458666                              |   22 |
| MEDIO | Probability at least 0.6367624892014637 and below the ALTO threshold |   13 |
| BAIXO | Probability below 0.6367624892014637                                 |  287 |

Threshold candidates are midpoints between validation scores, with 0 and 1 as the outer boundaries. ALTO uses the best F1 among candidates with an early warning when available. Ties favor more early warnings, then the higher threshold. The lower threshold maximizes F2 for MEDIO plus ALTO to favor coverage, with ties favoring the higher threshold. When ALTO already uses the lowest candidate, the lower threshold is halfway from zero to ALTO.

Including MEDIO yields precision of 13/35 (37.1%) and coverage of 13/19 (68.4%).

## Largest coefficients by absolute value

| Encoded feature        | Signed coefficient |
| ---------------------- | -----------------: |
| `segmento=Construtora` |          -2.136631 |
| `uf=PB`                |          -1.703925 |
| `uf=PE`                |          -1.521938 |

## Limitations

- Validation contains 19 positive rows from 8 distinct customers. Individual outcomes can materially change the aggregate metrics. The sample is too small to report reliable metrics by segment.
- The same validation cutoffs select the thresholds and measure performance. These are validation estimates.
- The balanced model's probabilities are uncalibrated. Use them to rank risk and assign bands. Display the band instead of a percentage chance. In validation, 11/22 (50.0%) of ALTO rows had a positive outcome.
- State indicators account for 2 of the three largest coefficients by absolute value. The history has few customers per state, so these weights may be unstable in new data. State coefficients have no specific reason phrase.
- Early cutoffs may have less than 365 days of history. Current registration attributes and current versions of old receivables can differ from historical values.
- The evaluation covers labeled cutoffs with a prior purchase and recency below the applicable segment loss limit. Construction early-warning results depend on the positive customers counted above and are insufficient evidence of segment-level performance.

## Why the model was not tuned further

Validation has 8 distinct customers with a positive outcome. Selecting a variant from those results would be too sensitive to chance, and the card requires a clear gain to justify a different model. The published logistic regression stays simple and explainable. Retrain it manually when more history is available.

## Operator calculation on the disposable database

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
