## Why

DATA-06 needs a reproducible set of historical customer snapshots to train and validate churn predictions against the 60-day baseline. DATA-05 turns DATA-04 and BACK-04 receivables into that dataset and reconciles it with the counts in the PRD.

## What Changes

- Add a TypeScript operator command that exports one CSV row per eligible customer and monthly cutoff, with purchase and payment features, the RN-18 label, and the 60-day baseline.
- Select receivables by issue date across both origins, use cutoff-time purchase and payment facts, and explain gaps in source coverage.
- Export the customer segment and state from the current registration at every cutoff. Replace explicit inactivity or blocking labels in the segment with `desconhecido`.
- Document the feature definitions, positive counts per cutoff, temporal train and validation split, and comparison with the PRD's 34 and 11 customers.

## Capabilities

### New Capabilities

- `churn-risk-dataset`: Reconstruct historical customer activity and export time-bounded training rows with auditable labels.

### Modified Capabilities

None.

## Impact

- Business: DATA-06 can train and compare against the baseline, and FRONT-10 can consume the eventual risk through DATA-06.
- Database and API: read the existing receivables and customer models. The HTTP contract, migrations, and runtime jobs are outside scope.
- Privacy and observability: the export contains the internal customer ID as its sole identifier. The CLI reports aggregate counts and safe diagnostics.
- Scope: training, weekly scoring, storing `RiscoChurn`, and segment-specific thresholds remain with follow-up tasks.
