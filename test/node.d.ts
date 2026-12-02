// Minimal types for the Node built-ins used by the tests. @types/node is left out on purpose, so `src` cannot use Node APIs.
declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    run<R>(store: T, callback: () => R): R;
    getStore(): T | undefined;
  }
}
