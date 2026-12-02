import { Queue } from './queue';

export interface Scheduler {
  /** Runs `task` when a slot is free. `front` puts it at the head of the queue (retries). */
  schedule<T>(task: () => Promise<T>, signal?: AbortSignal | null, front?: boolean): Promise<T>;
  /** Holds back every queued request until `ms` from now (never shortens a running pause). */
  pause(ms: number): void;
}

const WINDOW = 1000;

export function createScheduler(limit = Infinity, perSecond = Infinity): Scheduler {
  for (const n of [limit, perSecond]) {
    if (n !== Infinity && !(Number.isInteger(n) && n > 0))
      throw new TypeError('limit and throttle must be integers >= 1');
  }
  // Each job starts its task. Retries go to the front, aborted jobs are removed.
  const queue = new Queue<() => void>();
  const starts: number[] = [];
  let active = 0;
  let pausedUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pump = (): void => {
    while (!queue.isEmpty && active < limit) {
      const now = Date.now();
      while (starts.length && starts[0]! <= now - WINDOW) starts.shift();
      const wake = pausedUntil > now ? pausedUntil : starts.length >= perSecond ? starts[0]! + WINDOW : 0;
      if (wake) {
        clearTimeout(timer);
        timer = setTimeout(pump, wake - now);
        return;
      }
      if (perSecond < Infinity) starts.push(now);
      active++;
      queue.shift()!();
    }
  };

  return {
    schedule: async (task, signal, front) => {
      signal?.throwIfAborted();
      // Wait for a slot, then run the task here: it keeps the caller's async context (AsyncLocalStorage, tracing).
      await new Promise<void>((resolve, reject) => {
        const node = queue.add(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, front);
        const onAbort = (): void => {
          queue.remove(node);
          reject(signal!.reason);
        };
        signal?.addEventListener('abort', onAbort);
        pump();
      });
      try {
        return await task();
      } finally {
        active--;
        pump();
      }
    },
    pause: (ms) => {
      pausedUntil = Math.max(pausedUntil, Date.now() + ms);
    },
  };
}
