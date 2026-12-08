import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  churnFixture,
  dayMs,
  loadChurnService,
  loadSchedule,
  runAt,
  syntheticModel,
} from "../../../tests/churn-fixtures.js";

describe("daily churn schedule", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(runAt);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("attempts at startup and after 24 hours until stopped", async () => {
    const { startSchedule } = await loadSchedule();
    const run = vi.fn().mockResolvedValue(undefined);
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

  it("does not publish a second calculation after a same-day restart", async () => {
    const { startSchedule } = await loadSchedule();
    const { recalcularRisco } = await loadChurnService();
    const { repository, transaction } = churnFixture();
    const model = syntheticModel();
    const run = () => recalcularRisco({ repository, model });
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
    const { startSchedule } = await loadSchedule();
    const { recalcularRisco } = await loadChurnService();
    const { repository, transaction, committed } = churnFixture();
    const model = syntheticModel();
    const run = () => recalcularRisco({ repository, model });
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
