import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { schema } from "./schema";

let connection: DatabaseSync | undefined;
function open() {
  if (!connection) {
    const path = resolve(process.env.EXPENSE_DB_PATH || ".data/expenses.sqlite");
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    connection = new DatabaseSync(path);
    connection.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
    connection.exec(schema);
  }
  return connection;
}
export class PreparedStatement {
  constructor(private sql: string, private params: SQLInputValue[] = []) {}
  bind(...params: SQLInputValue[]) { return new PreparedStatement(this.sql, params); }
  async all<T>() { return { results: open().prepare(this.sql).all(...this.params) as T[] }; }
  async first<T>() { return (open().prepare(this.sql).get(...this.params) as T | undefined) ?? null; }
  execute() { return open().prepare(this.sql).run(...this.params); }
  async run() { return this.execute(); }
}
export function database() {
  return {
    prepare: (sql: string) => new PreparedStatement(sql),
    async batch(statements: PreparedStatement[]) {
      const conn = open(); conn.exec("BEGIN");
      try { const result = statements.map((s) => s.execute()); conn.exec("COMMIT"); return result; }
      catch (error) { conn.exec("ROLLBACK"); throw error; }
    },
  };
}
