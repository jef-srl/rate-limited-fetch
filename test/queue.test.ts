import { describe, expect, it } from 'vitest';
import { Queue } from '../src/queue';

/** Shifts every value out of `q`, front first. */
function drain<T>(q: Queue<T>): T[] {
  const out: T[] = [];
  while (!q.isEmpty) out.push(q.shift()!);
  return out;
}

describe('Queue', () => {
  it('starts empty and shifts undefined', () => {
    const q = new Queue<number>();
    expect(q.isEmpty).toBe(true);
    expect(q.shift()).toBeUndefined();
    expect(q.isEmpty).toBe(true);
  });

  it('is first in, first out', () => {
    const q = new Queue<number>();
    [1, 2, 3].forEach((n) => q.add(n));
    expect(q.isEmpty).toBe(false);
    expect(drain(q)).toEqual([1, 2, 3]);
    expect(q.isEmpty).toBe(true);
  });

  it('adds at the front', () => {
    const q = new Queue<string>();
    q.add('a');
    q.add('b');
    q.add('front', true);
    q.add('c');
    q.add('first', true);
    expect(drain(q)).toEqual(['first', 'front', 'a', 'b', 'c']);
  });

  it('adds at the front of an empty queue', () => {
    const q = new Queue<string>();
    q.add('only', true);
    expect(drain(q)).toEqual(['only']);
  });

  it.each([
    ['first', 0, [2, 3, 4]],
    ['middle', 2, [1, 2, 4]],
    ['last', 3, [1, 2, 3]],
  ])('removes the %s value', (_, index, rest) => {
    const q = new Queue<number>();
    const nodes = [1, 2, 3, 4].map((n) => q.add(n));
    q.remove(nodes[index]!);
    expect(drain(q)).toEqual(rest);
  });

  it('removes the only value', () => {
    const q = new Queue<number>();
    q.remove(q.add(1));
    expect(q.isEmpty).toBe(true);
  });

  it('ignores a node removed twice or already shifted', () => {
    const q = new Queue<number>();
    const [a, b] = [1, 2, 3].map((n) => q.add(n));
    q.remove(b!);
    q.remove(b!);
    q.shift();
    q.remove(a!);
    expect(drain(q)).toEqual([3]);
  });

  it('keeps the order across many adds, removes and shifts', () => {
    const q = new Queue<number>();
    const nodes = Array.from({ length: 100_000 }, (_, i) => q.add(i));
    nodes.forEach((node, i) => i % 2 && q.remove(node));
    for (let i = 0; i < 100; i += 2) expect(q.shift()).toBe(i);
    q.add(-1, true);
    expect(q.shift()).toBe(-1);
    expect(drain(q)).toHaveLength(50_000 - 50);
  });
});
