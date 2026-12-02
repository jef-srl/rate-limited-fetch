interface Link {
  prev: Link;
  next: Link;
}

/** A value in a `Queue`. Keep it to `remove` the value later. */
export interface QueueNode<T> extends Link {
  value: T;
}

/**
 * Double-ended queue on a circular doubly linked list: every operation is O(1).
 * `Array#shift` and `splice` are O(n) once an array outgrows V8's fast path (about 16k items).
 */
export class Queue<T> {
  /** Sentinel: `root.next` is the front, `root.prev` the back. */
  private readonly root: Link;

  constructor() {
    const root = {} as Link;
    root.prev = root.next = root;
    this.root = root;
  }

  get isEmpty(): boolean {
    return this.root.next === this.root;
  }

  /** Adds `value` at the back, or at the front when `front` is true. */
  add(value: T, front?: boolean): QueueNode<T> {
    const next = front ? this.root.next : this.root;
    const node: QueueNode<T> = { value, prev: next.prev, next };
    next.prev = next.prev.next = node;
    return node;
  }

  /** Removes and returns the front value, or `undefined` when the queue is empty. */
  shift(): T | undefined {
    // When empty, `node` is the sentinel: removing it is a no-op and its `value` is undefined.
    const node = this.root.next as QueueNode<T>;
    this.remove(node);
    return node.value;
  }

  /** Removes `node` from the queue. Does nothing when it was already removed or shifted. */
  remove(node: Link): void {
    node.prev.next = node.next;
    node.next.prev = node.prev;
    node.prev = node.next = node;
  }
}
