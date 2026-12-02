import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScheduler } from '../src/scheduler';

/** A task that resolves when `finish()` is called. */
function deferred(name: string, log: string[]) {
  let finish!: () => void;
  const done = new Promise<void>((r) => (finish = r));
  return {
    task: async () => {
      log.push(`start:${name}`);
      await done;
      return name;
    },
    finish: () => finish(),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createScheduler', () => {
  it('runs everything at once without limits', async () => {
    const s = createScheduler();
    const log: string[] = [];
    const tasks = ['a', 'b', 'c'].map((n) => deferred(n, log));
    const results = tasks.map((t) => s.schedule(t.task));
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(['start:a', 'start:b', 'start:c']);
    tasks.forEach((t) => t.finish());
    expect(await Promise.all(results)).toEqual(['a', 'b', 'c']);
  });

  it('respects the concurrency limit', async () => {
    const s = createScheduler(2);
    const log: string[] = [];
    const tasks = ['a', 'b', 'c', 'd'].map((n) => deferred(n, log));
    const results = tasks.map((t) => s.schedule(t.task));
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(['start:a', 'start:b']);
    tasks[1]!.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(['start:a', 'start:b', 'start:c']);
    tasks.forEach((t) => t.finish());
    expect(await Promise.all(results)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('releases the slot when a task rejects', async () => {
    const s = createScheduler(1);
    const failed = s.schedule(() => Promise.reject(new Error('x')));
    const next = s.schedule(async () => 'ok');
    await expect(failed).rejects.toThrow('x');
    expect(await next).toBe('ok');
  });

  it('respects the per-second throttle', async () => {
    const s = createScheduler(Infinity, 2);
    const starts: number[] = [];
    const t0 = Date.now();
    const results = Array.from({ length: 5 }, (_, i) =>
      s.schedule(async () => {
        starts.push(Date.now() - t0);
        return i;
      })
    );
    await vi.advanceTimersByTimeAsync(2500);
    expect(await Promise.all(results)).toEqual([0, 1, 2, 3, 4]);
    expect(starts).toEqual([0, 0, 1000, 1000, 2000]);
  });

  it('holds every request during a pause', async () => {
    const s = createScheduler();
    const starts: number[] = [];
    const t0 = Date.now();
    s.pause(1500);
    const run = () => s.schedule(async () => void starts.push(Date.now() - t0));
    const p = Promise.all([run(), run()]);
    await vi.advanceTimersByTimeAsync(1499);
    expect(starts).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(starts).toEqual([1500, 1500]);
  });

  it('never shortens a running pause', async () => {
    const s = createScheduler();
    const t0 = Date.now();
    s.pause(2000);
    s.pause(500);
    let at = -1;
    const p = s.schedule(async () => void (at = Date.now() - t0));
    await vi.advanceTimersByTimeAsync(2000);
    await p;
    expect(at).toBe(2000);
  });

  it('puts front jobs at the head of the queue', async () => {
    const s = createScheduler(1);
    const log: string[] = [];
    const first = deferred('first', log);
    const p1 = s.schedule(first.task);
    const p2 = s.schedule(async () => void log.push('start:queued'));
    const p3 = s.schedule(async () => void log.push('start:retry'), null, true);
    first.finish();
    await Promise.all([p1, p2, p3]);
    expect(log).toEqual(['start:first', 'start:retry', 'start:queued']);
  });

  it('rejects a queued job when its signal aborts', async () => {
    const s = createScheduler(1);
    const log: string[] = [];
    const blocker = deferred('blocker', log);
    const p1 = s.schedule(blocker.task);
    const ctrl = new AbortController();
    const p2 = s.schedule(async () => void log.push('start:aborted'), ctrl.signal);
    ctrl.abort(new Error('cancelled'));
    await expect(p2).rejects.toThrow('cancelled');
    blocker.finish();
    await p1;
    expect(log).toEqual(['start:blocker']);
  });

  it('keeps the order of the others when a job in the middle aborts', async () => {
    const s = createScheduler(1);
    const log: string[] = [];
    const blocker = deferred('blocker', log);
    const ctrl = new AbortController();
    const jobs = [
      s.schedule(blocker.task),
      s.schedule(async () => void log.push('start:a')),
      s.schedule(async () => void log.push('start:b'), ctrl.signal).catch(() => log.push('aborted:b')),
      s.schedule(async () => void log.push('start:c')),
    ];
    ctrl.abort();
    blocker.finish();
    await Promise.all(jobs);
    expect(log).toEqual(['start:blocker', 'aborted:b', 'start:a', 'start:c']);
  });

  it("runs the task in the caller's async context", async () => {
    const s = createScheduler(1);
    const als = new AsyncLocalStorage<string>();
    const seen: string[] = [];
    await Promise.all(
      ['a', 'b', 'c'].map((id) => als.run(id, () => s.schedule(async () => void seen.push(`${id}=${als.getStore()}`))))
    );
    expect(seen).toEqual(['a=a', 'b=b', 'c=c']);
  });

  it.each([
    [0, undefined],
    [-1, undefined],
    [NaN, undefined],
    [1.5, undefined],
    [undefined, 0],
    [undefined, 0.5],
  ])('rejects limit %s and throttle %s', (limit, perSecond) => {
    expect(() => createScheduler(limit, perSecond)).toThrow(TypeError);
  });

  it('rejects immediately when the signal is already aborted', async () => {
    const s = createScheduler();
    const task = vi.fn(async () => 1);
    await expect(s.schedule(task, AbortSignal.abort(new Error('early')))).rejects.toThrow('early');
    expect(task).not.toHaveBeenCalled();
  });
});
