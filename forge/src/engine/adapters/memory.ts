// In-memory engine for Forge. Forge functions cannot load DuckDB, so this adapter executes the SQL that
// tests/compiler.ts emits (resolved for a non-Zetaris engine, i.e. bare table names) over the exported snapshot.
// It accepts ONLY those templates and refuses anything else, so the "no model writes SQL" rule still holds:
// the SQL text is compiled from typed specs, and the result hash matches the DuckDB snapshot run.
import { METRICS, type Metric } from "../tests/compiler";
import type { DataAdapter, QueryResult } from "./zetaris";

export interface SnapshotTables {
  [table: string]: { columns: string[]; rows: unknown[][] };
}

const S = "'([^']+)'";
const LIST = "\\(((?:'[^']+'(?:, )?)+)\\)";

const RE_OUTCOME = new RegExp(
  `^SELECT b\\.period AS period, (.+) AS value FROM business_period b WHERE b\\.business_id = ${S} AND b\\.period BETWEEN ${S} AND ${S} GROUP BY b\\.period ORDER BY b\\.period$`,
);
const RE_DRIVER = new RegExp(
  `^SELECT d\\.period AS period, d\\.value AS value, d\\.source_period AS source_period FROM driver_month d WHERE d\\.series_id = ${S} AND d\\.period BETWEEN ${S} AND ${S} ORDER BY d\\.period$`,
);
const RE_TOTALS = new RegExp(
  `^SELECT SUM\\(b\\.revenue\\) AS revenue, SUM\\(b\\.cogs\\) AS cogs, SUM\\(b\\.units\\) AS units, SUM\\(b\\.transactions\\) AS transactions, COUNT\\(\\*\\) AS months FROM business_period b WHERE b\\.business_id = ${S} AND b\\.period IN ${LIST}$`,
);
const RE_CALENDAR = new RegExp(
  `^SELECT c\\.period AS period, c\\.easter_share AS easter_share, c\\.easter_date AS easter_date FROM calendar_month c WHERE c\\.period IN ${LIST} ORDER BY c\\.period$`,
);

/** SQL ROUND on DOUBLE: half away from zero (as DuckDB and Spark SQL do). */
export function sqlRound(x: number, digits: number): number {
  const f = 10 ** digits;
  return (Math.sign(x) * Math.round(Math.abs(x) * f)) / f;
}

const div = (a: number, b: number): number | null => (b === 0 ? null : a / b);

interface Sums {
  revenue: number;
  cogs: number;
  units: number;
  transactions: number;
}

/** The metric expressions of compiler.ts METRICS, evaluated on the group sums. */
const EVAL: Record<Metric, (s: Sums) => number | null> = {
  revenue: (s) => s.revenue,
  units: (s) => s.units,
  gross_margin_pct: (s) => {
    const r = div(s.cogs, s.revenue);
    return r === null ? null : sqlRound(100 * (1 - r), 4);
  },
  avg_ticket: (s) => {
    const r = div(s.revenue, s.transactions);
    return r === null ? null : sqlRound(r, 4);
  },
  unit_cost: (s) => {
    const r = div(s.cogs, s.units);
    return r === null ? null : sqlRound(r, 6);
  },
  unit_price: (s) => {
    const r = div(s.revenue, s.units);
    return r === null ? null : sqlRound(r, 6);
  },
};

function quoted(s: string): string[] {
  return [...s.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

const byFirst = (a: unknown[], b: unknown[]): number => {
  const x = String(a[0]);
  const y = String(b[0]);
  return x < y ? -1 : x > y ? 1 : 0;
};

export class MemoryAdapter implements DataAdapter {
  readonly engine = "forge-memory" as const;
  private idx: Record<string, Record<string, number>> = {};

  constructor(private tables: SnapshotTables) {
    for (const [name, t] of Object.entries(tables)) {
      this.idx[name] = Object.fromEntries(t.columns.map((c, i) => [c, i]));
    }
  }

  private rows(table: string): unknown[][] {
    const t = this.tables[table];
    if (!t) throw new Error(`snapshot has no table ${table}`);
    return t.rows;
  }

  private col(table: string, row: unknown[], column: string): unknown {
    const i = this.idx[table]?.[column];
    if (i === undefined) throw new Error(`table ${table} has no column ${column}`);
    return row[i];
  }

  private businessRows(id: string, keep: (period: string) => boolean): unknown[][] {
    return this.rows("business_period").filter(
      (r) => this.col("business_period", r, "business_id") === id && keep(String(this.col("business_period", r, "period"))),
    );
  }

  private sums(rows: unknown[][]): Sums {
    const s: Sums = { revenue: 0, cogs: 0, units: 0, transactions: 0 };
    for (const r of rows) for (const k of Object.keys(s) as (keyof Sums)[]) s[k] += Number(this.col("business_period", r, k));
    return s;
  }

  async query(sql: string): Promise<QueryResult> {
    const started = Date.now();
    const done = (columns: string[], rows: unknown[][]): QueryResult => ({ columns, rows, engine: this.engine, elapsed_ms: Date.now() - started });
    let m: RegExpExecArray | null;

    if ((m = RE_OUTCOME.exec(sql))) {
      const expr = m[1]!;
      const id = m[2]!;
      const from = m[3]!;
      const to = m[4]!;
      const metric = (Object.keys(METRICS) as Metric[]).find((k) => METRICS[k].expr === expr);
      if (!metric) throw new Error(`unknown metric expression: ${expr}`);
      const groups = new Map<string, unknown[][]>();
      for (const r of this.businessRows(id, (p) => p >= from && p <= to)) {
        const p = String(this.col("business_period", r, "period"));
        if (!groups.has(p)) groups.set(p, []);
        groups.get(p)!.push(r);
      }
      const periods = [...groups.keys()].sort();
      return done(["period", "value"], periods.map((p) => [p, EVAL[metric](this.sums(groups.get(p)!))]));
    }

    if ((m = RE_DRIVER.exec(sql))) {
      const id = m[1]!;
      const from = m[2]!;
      const to = m[3]!;
      const rows = this.rows("driver_month")
        .filter((r) => this.col("driver_month", r, "series_id") === id)
        .map((r) => [String(this.col("driver_month", r, "period")), this.col("driver_month", r, "value"), this.col("driver_month", r, "source_period")])
        .filter((r) => String(r[0]) >= from && String(r[0]) <= to)
        .sort(byFirst);
      return done(["period", "value", "source_period"], rows);
    }

    if ((m = RE_TOTALS.exec(sql))) {
      const want = new Set(quoted(m[2]!));
      const rows = this.businessRows(m[1]!, (p) => want.has(p));
      const s = this.sums(rows);
      const n = rows.length;
      return done(
        ["revenue", "cogs", "units", "transactions", "months"],
        [[n ? s.revenue : null, n ? s.cogs : null, n ? s.units : null, n ? s.transactions : null, n]],
      );
    }

    if ((m = RE_CALENDAR.exec(sql))) {
      const want = new Set(quoted(m[1]!));
      const rows = this.rows("calendar_month")
        .filter((r) => want.has(String(this.col("calendar_month", r, "period"))))
        .map((r) => [String(this.col("calendar_month", r, "period")), this.col("calendar_month", r, "easter_share"), this.col("calendar_month", r, "easter_date")])
        .sort(byFirst);
      return done(["period", "easter_share", "easter_date"], rows);
    }

    throw new Error("the in-memory engine only runs SQL compiled by tests/compiler.ts");
  }
}
