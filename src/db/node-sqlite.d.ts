// Minimal types for Node's built-in SQLite, used only by migrations.test.ts (vitest runs on Node).
// Kept local so the app doesn't pull in @types/node, whose timer types differ from React Native's.
declare module 'node:sqlite' {
  interface StatementSync {
    run(...params: unknown[]): unknown;
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
