---
title: ADR-0006
status: proposed
date: 2026-12-03
owners: [Luana Allatta Guerra]
tags: [churn, dataset, customer-features]
supersedes: null
superseded_by: null
---

# 0006: Use current customer attributes for churn

## Context

DATA-05 exports historical activity for DATA-06. ERP synchronization overwrites the customer record, so segment and state at a historical cutoff cannot be reconstructed. The scoring job will read the current customer registration. DATA-06 needs segment to evaluate whether the common 90-day inactivity rule fits construction companies and other customers. Management also reviews results by state.

## Decision

On 2026-12-03, project management confirmed the use of current segment and state for DATA-05. The ADR remains proposed pending formal acceptance.

Read segment and state from the same current registration snapshot used to generate the dataset and copy them to each eligible cutoff. Map explicit blocked or inactive segment labels to `desconhecido`. DATA-06 needs the same interpretation of these fields when scoring. Purchases and payments retain their historical date boundaries, and DATA-05 applies the existing RN-18 rule to all rows.

## Consequences

### Positive

- Data preparation and scoring use categories from the same source.
- The export supports segment-level evaluation and state-level reporting.

### Negative

- Customer attributes can reflect changes that happened after a historical cutoff or its label window. Segment-level performance therefore uses the registration available at generation time.
- The input must be checked for status-like segment labels before training. Scoring must preserve the fallback category mapping.

## Alternatives considered

### Suppress attributes updated after the cutoff

The update timestamp describes the current row and any changed field. It cannot establish the historical segment or state, and blank cells can indirectly indicate an update after the cutoff.

### Track customer attributes over time

Versioned customer data would let later exports reconstruct these fields at a cutoff. It would require a new source history and would leave already elapsed cutoffs without an observable version.

## References

- [DATA-05 change summary](../changes/build-churn-dataset.md)
- [DATA-05 dataset design](../../openspec/changes/build-churn-dataset/design.md)
- [Feature definitions and validation](../data/churn-variaveis.md)
