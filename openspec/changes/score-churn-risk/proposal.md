## Why

DistriLux notices lost customers after they have already stopped buying. DATA-06 (S3T06, F26) uses the DATA-05 dataset to measure whether the model can warn earlier than the 60-day rule and publish a weekly risk for each active customer under US-026, RN-18, and RN-20.

## What Changes

- Train a logistic regression in Python and validate it on later monthly cutoffs against `regraMaisDe60Dias`. Record the early-warning comparison, precision, coverage, chosen risk thresholds, and limitations in `docs/data/churn-modelo.md`.
- Export versioned model parameters for TypeScript scoring. Reuse the DATA-05 purchase and payment feature calculations and derive a plain-language reason from the main risk contribution.
- Publish a complete weekly calculation for active customers after verifying history and ERP receivable coverage. Check for a due calculation daily and provide `pnpm data:churn-score` for an on-demand attempt.

## Capabilities

### New Capabilities

- `churn-risk-scoring` covers training, model validation, and publication of customer churn risk.

### Modified Capabilities

None.

## Impact

- **Business.** FRONT-10, FRONT-07, MOB-02, and QA-01 can use calculated risk from the existing portal data. Training depends on the DATA-05 export, the real DATA-04 history load, and complete BACK-04 receivable coverage.
- **API and database.** The existing risk contracts consume dated rows in `RiscoChurn`. The change requires no HTTP contract or migration changes. Each calculation appends one row per active customer as a single batch.
- **Security and observability.** Raw files and training rows stay private. The model artifact contains learned parameters, and the operator output reports aggregate counts and safe reasons.
- **Documentation.** Document the split, evaluation, model limitations, and operator commands. Include the consumer and QA handoff in the pull request.

## In scope

- Offline training and manual model export, the validation report, TypeScript scoring and risk reasons, weekly persistence, and the scheduled and manual entry points.

## Non-goals

- Screens and consumer implementation for FRONT-10, FRONT-07, and MOB-02.
- Segment-specific churn thresholds while question 18 is pending.
- Automatic retraining. A new training run and model artifact go through a separate manual pull request.
