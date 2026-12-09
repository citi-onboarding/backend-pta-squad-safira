interface ScheduleOptions<Result> {
  run: () => Promise<Result>;
  intervalMs: number;
  onError?: (error: unknown) => void;
  retry?: {
    delayMs: number;
    maxAttempts: number;
    shouldRetry: (result: Result) => boolean;
  };
}

export interface Schedule {
  /** Stops the timers and settles when the run in progress has finished. */
  stop(): Promise<void>;
}

export function startSchedule<Result>({
  run,
  intervalMs,
  onError,
  retry,
}: ScheduleOptions<Result>): Schedule {
  const inFlight = new Set<Promise<void>>();
  const pendingRetries = new Set<ReturnType<typeof setTimeout>>();
  let stopped = false;

  const tick = (attempt: number) => {
    const current = run()
      .then((result) => {
        if (
          stopped ||
          !retry ||
          attempt >= retry.maxAttempts ||
          !retry.shouldRetry(result)
        ) {
          return;
        }
        const timer = setTimeout(() => {
          pendingRetries.delete(timer);
          tick(attempt + 1);
        }, retry.delayMs);
        pendingRetries.add(timer);
      })
      .catch((error: unknown) => {
        onError?.(error);
      })
      .finally(() => {
        inFlight.delete(current);
      });
    inFlight.add(current);
  };
  const regularTick = () => {
    tick(0);
  };
  const first = setTimeout(regularTick, 0);
  const every = setInterval(regularTick, intervalMs);

  return {
    async stop() {
      stopped = true;
      clearTimeout(first);
      clearInterval(every);
      for (const timer of pendingRetries) clearTimeout(timer);
      pendingRetries.clear();
      await Promise.all(inFlight);
    },
  };
}
