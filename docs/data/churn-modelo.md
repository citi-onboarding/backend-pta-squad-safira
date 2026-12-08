# Churn model validation (DATA-06)

Model `churn-logreg-2026-12-08-ab9dedf14577` was trained on 2026-12-08 with balanced logistic regression using the `liblinear` solver.

## Temporal split

| Partition  | Monthly cutoffs          | Cutoffs | Rows | Positive labels |
| ---------- | ------------------------ | ------: | ---: | --------------: |
| Training   | 2025-07-31 to 2026-03-31 |       9 | 1010 |              54 |
| Excluded   | 2026-04-30, 2026-05-31   |       2 |  219 |              11 |
| Validation | 2026-06-30 to 2026-08-31 |       3 |  319 |              16 |

The final training outcome window ends on 2026-06-29. Preprocessing and model fitting use the training partition.

| Cutoff     | Rows | Positive labels |
| ---------- | ---: | --------------: |
| 2025-07-31 |  114 |               6 |
| 2025-08-31 |  112 |               5 |
| 2025-09-30 |  113 |               3 |
| 2025-10-31 |  114 |               6 |
| 2025-11-30 |  112 |               5 |
| 2025-12-31 |  113 |               8 |
| 2026-01-31 |  111 |               7 |
| 2026-02-28 |  111 |               7 |
| 2026-03-31 |  110 |               7 |
| 2026-04-30 |  110 |               6 |
| 2026-05-31 |  109 |               5 |
| 2026-06-30 |  106 |               5 |
| 2026-07-31 |  105 |               6 |
| 2026-08-31 |  108 |               5 |

## Early warning and high-risk performance

| Method              | Customers warned at least 30 days early | Positive flagged rows |    Precision |     Coverage |
| ------------------- | --------------------------------------: | --------------------: | -----------: | -----------: |
| Model at ALTO       |                                     3/7 |                     8 | 8/21 (38.1%) | 8/16 (50.0%) |
| `regraMaisDe60Dias` |                                     0/7 |                     5 | 5/13 (38.5%) | 5/16 (31.2%) |

An early warning counts a distinct customer once when a positive validation cutoff is at least 30 days before the 90-day event and recency is at most 60 days. The strict baseline starts after day 60, so it cannot warn within that window. Precision and coverage use validation rows.

## Comparison without state

Both models use the same temporal split, fitting procedure, and threshold selection rule. The comparison removes `uf` from the inputs and fits its own coefficients and thresholds. The published model includes segment and state as specified in the card.

| ALTO metric                             | Published model | Model without state |
| --------------------------------------- | --------------: | ------------------: |
| Customers warned at least 30 days early |             3/7 |                 1/7 |
| Precision                               |    8/21 (38.1%) |        6/12 (50.0%) |
| Coverage                                |    8/16 (50.0%) |        6/16 (37.5%) |

## Risk bands

| Band  | Validation rule                                                      | Rows |
| ----- | -------------------------------------------------------------------- | ---: |
| ALTO  | Probability at least 0.8381515199726796                              |   21 |
| MEDIO | Probability at least 0.8039180136891756 and below the ALTO threshold |    7 |
| BAIXO | Probability below 0.8039180136891756                                 |  291 |

Threshold candidates are midpoints between validation scores, with 0 and 1 as the outer boundaries. ALTO uses the best F1 among candidates with an early warning when available. Ties favor more early warnings, then the higher threshold. The lower threshold maximizes F2 for MEDIO plus ALTO to favor coverage, with ties favoring the higher threshold. When ALTO already uses the lowest candidate, the lower threshold is halfway from zero to ALTO.

Including MEDIO yields precision of 9/28 (32.1%) and coverage of 9/16 (56.2%).

## Largest coefficients by absolute value

| Encoded feature | Signed coefficient |
| --------------- | -----------------: |
| `uf=PB`         |          -2.409803 |
| `compras90Dias` |          -1.502552 |
| `uf=PE`         |          -1.478555 |

## Limitations

- Validation contains 16 positive rows from 7 distinct customers. Individual outcomes can materially change the aggregate metrics. The sample is too small to report reliable metrics by segment.
- The same validation cutoffs select the thresholds and measure performance. These are validation estimates.
- The balanced model's probabilities are uncalibrated. Use them to rank risk and assign bands. Display the band instead of a percentage chance. In validation, 8/21 (38.1%) of ALTO rows had a positive outcome.
- State indicators account for 2 of the three largest coefficients by absolute value. The history has few customers per state, so these weights may be unstable in new data. State coefficients have no specific reason phrase. The comparison without state found 1/7 early warnings, with precision and coverage shown above.
- Early cutoffs may have less than 365 days of history. Current registration attributes and current versions of old receivables can differ from historical values.
- The latest payment date on a `PLANILHA` receivable across the database bounds the spreadsheet contribution to the overdue balance. The due date must be on or before that date and meet the existing as-of checks. With no dated spreadsheet payments, spreadsheet receivables contribute zero. ERP receivables use the existing as-of checks. Settlement history can still have gaps before the limit. Can the PM obtain an updated spreadsheet with settlements for the legacy receivables? Reloading a complete, up-to-date settlement history would make this rule unnecessary.
- Recent purchase features can still drift from the training period because they use purchases observable through the available receivables. How does the PM want to assess this remaining drift as newer outcomes become available?
- The label applies one 90-day window to all segments pending question 18. The evaluation covers only the DATA-05 population with a prior purchase and under 90 days of inactivity at the cutoff.

The regenerated training CSV has the same SHA-256 across all 1,548 rows. The disposable scoring run published 103 rows. The model assigned 19 ALTO, 4 MEDIO, and 78 BAIXO. The 90-day rule added 2 ALTO, and the no-purchase rule added zero. The preceding reference batch had 40 model-assigned ALTO rows.

## Why the model was not tuned further

Validation has 7 distinct customers with a positive outcome. Selecting a variant from those results would be too sensitive to chance, and the card requires a clear gain to justify a different model. The published logistic regression stays simple and explainable. Retrain it manually when more history is available.
