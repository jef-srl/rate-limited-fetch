export interface Scheduler {
  /** Runs `task` when a slot is free. `front` puts it at the head of the queue (retries). */
  schedule<T>(task: () => Promise<T>, signal?: AbortSignal | null, front?: boolean): Promise<T>;
  /** Holds back every queued request until `ms` from now (never shortens a running pause). */
  pause(ms: number): void;
}

const WINDOW = 1000;

export function createScheduler(limit = Infinity, perSecond = Infinity): Scheduler {
  const queue: (() => void)[] = [];
  const starts: number[] = [];
  let active = 0;
  let pausedUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pump = (): void => {
    while (queue.length && active < limit) {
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
    schedule: (task, signal, front) =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        // Only fires while the job is queued: `job` removes the listener as soon as it leaves the queue.
        const onAbort = (): void => {
          queue.splice(queue.indexOf(job), 1);
          reject(signal!.reason);
        };
        const settle =
          <V>(fn: (v: V) => void) =>
          (v: V): void => {
            active--;
            fn(v);
            pump();
          };
        const job = (): void => {
          signal?.removeEventListener('abort', onAbort);
          task().then(settle(resolve), settle(reject));
        };
        signal?.addEventListener('abort', onAbort);
        if (front) queue.unshift(job);
        else queue.push(job);
        pump();
      }),
    pause: (ms) => {
      pausedUntil = Math.max(pausedUntil, Date.now() + ms);
    },
  };
}
