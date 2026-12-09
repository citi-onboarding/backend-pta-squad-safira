---
title: ADR-0010
status: proposed
date: 2026-12-08
owners: [Beatriz Holanda]
tags: [churn, architecture, operations]
supersedes: null
superseded_by: null
---

# 0010: Allow the churn operator command to compose the churn module

## Context

DATA-06 requires a scheduled calculation and an operator command. Both entry points must use the same source checks, six-day freshness check, database lock, and atomic publication. The normal data script boundary permits shared code. The churn use case and its repository belong to `src/modules/churn/`.

## Decision

Allow `scripts/data/run-churn-score.ts` to import `recalculateChurnRisk` and `PrismaChurnRepository` from the churn module. Keep this exception specific to the operator command. Compose its database, model, and logger at the entry point. Keep all scoring and publication rules behind the same service used by the server. The exception remains proposed pending the PM's approval in the PR.

## Consequences

### Positive

- Scheduled and manual calculations apply the same readiness, freshness, concurrency, and rollback rules.
- Operators can run the use case directly without an additional HTTP surface.

### Negative

- The operator script depends on the churn module's service and repository interfaces. Changes to those interfaces must account for both entry points.

## Alternatives considered

### Move the publication use case into shared code

That would put churn-specific persistence and orchestration in a layer used by multiple modules. The limited exception keeps ownership of publication in the churn module.

### Expose an HTTP action for operators

That would add endpoint authentication, authorization, and an externally consumed contract for a command that runs from the backend checkout.

## References

- [DATA-06 design](../../openspec/changes/score-churn-risk/design.md)
- [DATA-06 change summary](../changes/score-churn-risk.md)
- [ADR-0003](0003-in-process-erp-sync-schedule-with-database-lock.md)
