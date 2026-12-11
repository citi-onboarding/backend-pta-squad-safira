import { afterEach, describe, expect, it, vi } from "vitest";

import { startSchedule } from "../../shared/schedule/start-schedule.js";

const HOUR = 60 * 60 * 1000;

describe("startSchedule", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs at once and then every interval until stopped", async () => {
    vi.useFakeTimers();
    const run = vi.fn().mockResolvedValue({ skipped: false });

    const schedule = startSchedule({ run, intervalMs: HOUR });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(HOUR);
    expect(run).toHaveBeenCalledTimes(2);

    await schedule.stop();
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps running after a failed run, so the next hour retries", async () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error("database down"))
      .mockResolvedValue({ skipped: false });

    const schedule = startSchedule({ run, intervalMs: HOUR, onError });
    await vi.advanceTimersByTimeAsync(HOUR);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
    await schedule.stop();
  });

  it("waits for the run in progress when stopped", async () => {
    vi.useFakeTimers();
    let finish: () => void = () => undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const schedule = startSchedule({ run, intervalMs: HOUR });
    await vi.advanceTimersByTimeAsync(0);

    let stopped = false;
    const stopping = schedule.stop().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);

    finish();
    await stopping;
    expect(stopped).toBe(true);
  });
});
