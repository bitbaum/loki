/**
 * A stand-in for `@/db`'s drizzle client in tests that must import a module
 * which talks to the database, without one. Point DATABASE_URL at a closed
 * port first (postgres-js connects lazily, so nothing dials it), import `db`,
 * then `installFakeDb(db, state)`: every select/insert/update/delete/
 * transaction and `db.query.<table>.findFirst` answers from `state` and is
 * recorded in `state.calls`, so a test can assert that a refused request
 * never reached the database at all.
 */
export interface FakeDbState {
  /** Rows every `select(...)…` chain resolves to (a function to vary per call). */
  selectRows: unknown[] | ((n: number) => unknown[]);
  /** Rows `insert(...).returning()` resolves to. */
  insertRows: unknown[];
  /** Rows `update(...)…returning()` resolves to. */
  updateRows: unknown[];
  /** Rows `delete(...)…returning()` resolves to. */
  deleteRows: unknown[];
  /** What `db.query.<table>.findFirst` returns, by table name. */
  findFirst: Record<string, unknown>;
  calls: { op: string; table?: string; values?: unknown }[];
}

export function fakeDbState(over: Partial<FakeDbState> = {}): FakeDbState {
  return {
    selectRows: [],
    insertRows: [],
    updateRows: [],
    deleteRows: [],
    findFirst: {},
    calls: [],
    ...over,
  };
}

type Chain = Promise<unknown> & Record<string, (...args: unknown[]) => Chain>;

function chain(result: () => unknown, onValues?: (v: unknown) => void): Chain {
  let promise: Promise<unknown> | null = null;
  const run = () => (promise ??= Promise.resolve().then(result));
  const target = {
    then: (a?: (v: unknown) => unknown, b?: (e: unknown) => unknown) => run().then(a, b),
    catch: (b: (e: unknown) => unknown) => run().catch(b),
    finally: (f: () => void) => run().finally(f),
  } as unknown as Chain;
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return (t as unknown as Record<string | symbol, unknown>)[prop];
      return (...args: unknown[]) => {
        if ((prop === "values" || prop === "set") && onValues) onValues(args[0]);
        return chain(result, onValues);
      };
    },
  });
}

const tableName = (table: unknown): string => {
  const sym = Object.getOwnPropertySymbols(table ?? {}).find((s) => String(s).includes("BaseName"));
  return sym ? String((table as Record<symbol, unknown>)[sym]) : "?";
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function installFakeDb(db: any, state: FakeDbState): void {
  let selects = 0;
  db.select = () => {
    state.calls.push({ op: "select" });
    const n = selects++;
    return chain(() =>
      typeof state.selectRows === "function" ? state.selectRows(n) : state.selectRows,
    );
  };
  db.insert = (table: unknown) => {
    const call: FakeDbState["calls"][number] = { op: "insert", table: tableName(table) };
    state.calls.push(call);
    return chain(
      () => state.insertRows,
      (v) => (call.values = v),
    );
  };
  db.update = (table: unknown) => {
    const call: FakeDbState["calls"][number] = { op: "update", table: tableName(table) };
    state.calls.push(call);
    return chain(
      () => state.updateRows,
      (v) => (call.values = v),
    );
  };
  db.delete = (table: unknown) => {
    state.calls.push({ op: "delete", table: tableName(table) });
    return chain(() => state.deleteRows);
  };
  db.execute = () => {
    state.calls.push({ op: "execute" });
    return chain(() => []);
  };
  db.transaction = async (fn: (tx: unknown) => unknown) => {
    state.calls.push({ op: "transaction" });
    return fn(db);
  };
  for (const name of Object.keys(db.query ?? {})) {
    db.query[name].findFirst = async () => {
      state.calls.push({ op: "findFirst", table: name });
      return state.findFirst[name];
    };
    db.query[name].findMany = async () => {
      state.calls.push({ op: "findMany", table: name });
      return [];
    };
  }
}
