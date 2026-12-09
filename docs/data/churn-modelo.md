# Churn model validation (DATA-06)

Model `churn-logreg-2026-12-09-a13c373498ac` was trained on 2026-12-09 with balanced logistic regression using the `liblinear` solver.

<!-- prettier-ignore-start -->

## Temporal split

| Partition | Monthly cutoffs | Cutoffs | Rows | Positive labels | Incomplete outcomes excluded |
| --- | --- | ---: | ---: | ---: | ---: |
| Training | 2025-07-31 to 2026-03-31 | 9 | 1022 | 57 | 1 |
| Excluded | 2026-04-30, 2026-05-31 | 2 | 221 | 13 | 0 |
| Validation | 2026-06-30 to 2026-08-31 | 3 | 211 | 16 | 111 |

Training label observation ends by 2026-06-29 so no training outcome depends on data from the validation period. Preprocessing and model fitting use the training partition.

| Cutoff | Rows | Positive labels |
| --- | ---: | ---: |
| 2025-07-31 | 117 | 9 |
| 2025-08-31 | 115 | 7 |
| 2025-09-30 | 116 | 5 |
| 2025-10-31 | 114 | 5 |
| 2025-11-30 | 113 | 5 |
| 2025-12-31 | 114 | 7 |
| 2026-01-31 | 111 | 6 |
| 2026-02-28 | 111 | 6 |
| 2026-03-31 | 111 | 7 |
| 2026-04-30 | 111 | 7 |
| 2026-05-31 | 110 | 6 |
| 2026-06-30 | 70 | 5 |
| 2026-07-31 | 69 | 6 |
| 2026-08-31 | 72 | 5 |

## Early warning and high-risk performance

An early warning counts a distinct customer once at a positive validation cutoff that precedes loss by at least 30 days. That includes day 60 for regular and unknown segments and day 150 for construction. S3T06 requires the strict more-than-60-day baseline, which can warn early for construction. Precision and coverage use validation rows.

Both models use the same split and fitting and threshold selection procedures. The comparison model omits state and uses its own validation thresholds.

| Cohort | Method | Customers warned at least 30 days early | Positive flagged rows | Precision | Coverage |
| --- | --- | ---: | ---: | ---: | ---: |
| All | Model at ALTO | 3/7 | 8 | 8/19 (42.1%) | 8/16 (50.0%) |
| All | `regraMaisDe60Dias` | 0/7 | 5 | 5/13 (38.5%) | 5/16 (31.2%) |
| All | Model without state at ALTO | 3/7 | 8 | 8/21 (38.1%) | 8/16 (50.0%) |
| Regular and unknown | Model at ALTO | 3/7 | 8 | 8/19 (42.1%) | 8/16 (50.0%) |
| Regular and unknown | `regraMaisDe60Dias` | 0/7 | 5 | 5/13 (38.5%) | 5/16 (31.2%) |
| Regular and unknown | Model without state at ALTO | 3/7 | 8 | 8/21 (38.1%) | 8/16 (50.0%) |
| Construtora | Model at ALTO | 0/0 | 0 | Unavailable | Unavailable |
| Construtora | `regraMaisDe60Dias` | 0/0 | 0 | Unavailable | Unavailable |
| Construtora | Model without state at ALTO | 0/0 | 0 | Unavailable | Unavailable |

The dataset includes 41 distinct construction customers. Construction validation has 0 labelable rows and 0 positives. The distinct customer count among those positives is 0.

## Risk bands

| Band | Validation rule | Rows |
| --- | --- | ---: |
| ALTO | Probability at least 0.7503834304458628 | 19 |
| MEDIO | Probability at least 0.6367624892014632 and below the ALTO threshold | 13 |
| BAIXO | Probability below 0.6367624892014632 | 179 |

Threshold candidates are midpoints between validation scores, with 0 and 1 as the outer boundaries. ALTO uses the best F1 among candidates with an early warning when available. Ties favor more early warnings, then the higher threshold. The lower threshold maximizes F2 for MEDIO plus ALTO to favor coverage, with ties favoring the higher threshold. When ALTO already uses the lowest candidate, the lower threshold is halfway from zero to ALTO.

Including MEDIO yields precision of 10/32 (31.2%) and coverage of 10/16 (62.5%).

## Largest coefficients by absolute value

| Encoded feature | Signed coefficient |
| --- | ---: |
| `segmento=construtora` | -2.136631 |
| `uf=PB` | -1.703925 |
| `uf=PE` | -1.521938 |

## Limitations

- Validation contains 16 positive rows from 7 distinct customers. Individual outcomes can materially change the aggregate metrics. The sample is too small to report reliable metrics by segment.
- The same validation cutoffs select the thresholds and measure performance. These are validation estimates.
- The balanced model's probabilities are uncalibrated. Use them to rank risk and assign bands. Display the band instead of a percentage chance. In validation, 8/19 (42.1%) of ALTO rows had a positive outcome.
- State indicators account for 2 of the three largest coefficients by absolute value. The history has few customers per state, so these weights may be unstable in new data. State coefficients have no specific reason phrase.
- Early cutoffs may have less than 365 days of history. Current registration attributes and current versions of old receivables can differ from historical values.
- The evaluation covers labeled cutoffs with a prior purchase and recency below the applicable segment loss limit. Construction has no validation rows with complete follow-up. Evaluating construction requires source coverage through the full 180-day horizon after a validation cutoff.

## Why the model was not tuned further

Validation has 7 distinct customers with a positive outcome. Selecting a variant from those results would be too sensitive to chance, and the card requires a clear gain to justify a different model. The published logistic regression stays simple and explainable. Retrain it manually when more history is available.

<!-- prettier-ignore-end -->
