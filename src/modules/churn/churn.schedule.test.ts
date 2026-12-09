import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { syntheticModel } from "../../shared/churn/churn-test-doubles.js";
import { startSchedule } from "../../shared/schedule/start-schedule.js";
import { recalculateChurnRisk } from "./churn.service.js";
import {
  churnFixture,
  dayMs,
  historyRun,
  receivableRun,
  runAt,
} from "./churn-test-doubles.js";

const delayMs = 5 * 60_000;
const maxAttempts = 6;
const syncInProgressResult = {
  status: "incomplete-coverage",
  reason: "receivable-sync-in-progress",
};
const retryableResults = [
  syncInProgressResult,
  { status: "incomplete-coverage", reason: "receivable-sync-changed" },
];

function startRetrySchedule(result: { status: string; reason?: string }) {
  const run = vi.fn(() => Promise.resolve(result));
  const shouldRetry = vi.fn((outcome: unknown) =>
    retryableResults.some((retryable) => retryable === outcome),
  );
  const options = {
    run,
    intervalMs: dayMs,
    retry: { delayMs, maxAttempts, shouldRetry },
  };
  return { run, shouldRetry, schedule: startSchedule(options) };
}

describe("daily churn schedule", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(runAt);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("attempts at startup and after 24 hours until stopped", async () => {
    const run = vi.fn().mockResolvedValue(syncInProgressResult);
    const schedule = startSchedule({ run, intervalMs: dayMs });

    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(dayMs - 1);
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      await schedule.stop();
    }
    await vi.advanceTimersByTimeAsync(dayMs);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it.each(retryableResults)(
    "retries $reason after five minutes",
    async (result) => {
      const { run, schedule } = startRetrySchedule(result);

      try {
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(delayMs - 1);
        expect(run).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1);
        expect(run).toHaveBeenCalledTimes(2);
      } finally {
        await schedule.stop();
      }
    },
  );

  it.each([
    { status: "recent", reason: "recent-calculation" },
    { status: "incomplete-coverage", reason: "missing-history" },
  ])("does not retry $reason", async (result) => {
    const { run, shouldRetry, schedule } = startRetrySchedule(result);

    try {
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(delayMs);

      expect(run).toHaveBeenCalledOnce();
      expect(shouldRetry).toHaveBeenCalledWith(result);
    } finally {
      await schedule.stop();
    }
  });

  it("stops after six retries until the next scheduled attempt", async () => {
    const { run, schedule } = startRetrySchedule(syncInProgressResult);

    try {
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(delayMs * maxAttempts);
      expect(run).toHaveBeenCalledTimes(1 + maxAttempts);
      await vi.advanceTimersByTimeAsync(delayMs);
      expect(run).toHaveBeenCalledTimes(1 + maxAttempts);
    } finally {
      await schedule.stop();
    }
  });

  it("cancels a pending retry when stopped", async () => {
    const result = syncInProgressResult;
    const { run, shouldRetry, schedule } = startRetrySchedule(result);

    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(shouldRetry).toHaveBeenCalledWith(result);
    } finally {
      await schedule.stop();
    }
    await vi.advanceTimersByTimeAsync(delayMs);

    expect(run).toHaveBeenCalledOnce();
  });

  it("does not publish a second calculation after a same-day restart", async () => {
    const { repository, transaction } = churnFixture();
    const model = syntheticModel();
    const run = () => recalculateChurnRisk({ repository, model });
    const initial = startSchedule({ run, intervalMs: dayMs });

    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(transaction.saveScores).toHaveBeenCalledOnce();
    } finally {
      await initial.stop();
    }
    await vi.advanceTimersByTimeAsync(dayMs / 4);

    const restarted = startSchedule({ run, intervalMs: dayMs });
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(transaction.saveScores).toHaveBeenCalledOnce();
    } finally {
      await restarted.stop();
    }
  });

  it("recalculates between six and seven days despite an intervening restart", async () => {
    const coverage = [
      historyRun(),
      receivableRun({
        iniciouEm: new Date(runAt.getTime() - 60_000),
        terminouEm: runAt,
      }),
    ];
    const { repository, transaction, committed } = churnFixture({ coverage });
    const model = syntheticModel();
    const run = () => recalculateChurnRisk({ repository, model });
    const initial = startSchedule({ run, intervalMs: dayMs });

    try {
      await vi.advanceTimersByTimeAsync(3.5 * dayMs);
      expect(transaction.saveScores).toHaveBeenCalledOnce();
    } finally {
      await initial.stop();
    }

    const restarted = startSchedule({ run, intervalMs: dayMs });
    try {
      await vi.advanceTimersByTimeAsync(2 * dayMs);
      expect(transaction.saveScores).toHaveBeenCalledOnce();
      coverage.push(
        receivableRun({
          iniciouEm: new Date(Date.now() - 60_000),
          terminouEm: new Date(),
          relatorio: { modo: "INCREMENTAL" },
        }),
      );
      await vi.advanceTimersByTimeAsync(dayMs);
      expect(transaction.saveScores).toHaveBeenCalledTimes(2);
      expect(committed.map(({ calculadoEm }) => calculadoEm)).toEqual([
        runAt,
        new Date(runAt.getTime() + 6.5 * dayMs),
      ]);
    } finally {
      await restarted.stop();
    }
  });
});
