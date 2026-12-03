// The owner's monthly figures from a Confluence page table (storage format, XHTML).
// The page is fetched through a ConfluencePages interface (Forge: requestConfluence in platform.ts; tests: fixtures),
// the table is parsed here without any HTML library, validated strictly (every problem is reported, nothing is
// guessed or skipped silently) and stored as a business dataset that the in-memory engine runs the same SQL on.
import { shiftPeriod } from "./engine/stats/series";
import { InputError } from "./errors";
import { KEYS, type KeyValueStore } from "./storage";

// ---------- the page source ----------

export interface ConfluencePage {
  id: string;
  title: string;
  version: number | null;
  /** Body in storage format (XHTML). */
  storage: string;
}

export interface ConfluencePages {
  /** GET /wiki/api/v2/pages/{id}?body-format=storage, as the calling user. */
  getPage(pageId: string): Promise<ConfluencePage>;
}

/** Page id from an id or a Confluence page URL (/wiki/spaces/KEY/pages/123/Title, .../pages/edit-v2/123, viewpage.action?pageId=123). */
export function pageIdOf(input: unknown): string {
  if (typeof input !== "string" || input.trim() === "") throw new InputError("page is required (a Confluence page id or URL)");
  const s = input.trim();
  if (/^\d{1,20}$/.test(s)) return s;
  const m = /\/pages\/(?:edit-v2\/|edit\/)?(\d{1,20})(?:[/?#]|$)/.exec(s) ?? /[?&]pageId=(\d{1,20})(?:&|#|$)/.exec(s);
  if (m) return m[1]!;
  if (/\/wiki\/x\//.test(s)) throw new InputError("short links (/wiki/x/...) cannot be resolved; open the page and copy its full URL or page id");
  throw new InputError(`"${s.slice(0, 120)}" is not a Confluence page id or page URL`);
}

// ---------- storage-format table parsing ----------

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", euro: "€", ndash: "–", mdash: "—",
  minus: "−", thinsp: " ", ensp: " ", emsp: " ", hellip: "…", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”",
};

/** Decodes named and numeric character references. Unknown names stay as written (and then fail validation). */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,31});/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[ref.toLowerCase()] ?? whole;
  });
}

/** Tags whose boundaries separate words inside a cell (paragraphs, line breaks, list items). */
const BLOCK = new Set(["p", "br", "div", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "blockquote"]);

export type Table = string[][];

/**
 * Top-level tables of a storage-format body, as rows of cell texts (tags removed, entities decoded, whitespace
 * collapsed). Merged cells and tables nested in a cell are refused: their meaning would have to be guessed.
 */
export function parseTables(storage: string): Table[] {
  const tables: Table[] = [];
  let depth = 0;
  let table: Table | null = null;
  let row: string[] | null = null;
  let cell: string | null = null;
  const token = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+|<)/g;
  let m: RegExpExecArray | null;
  while ((m = token.exec(storage))) {
    const [, cdata, close, rawName, attrs, selfClose, text] = m;
    const textPart = cdata ?? text;
    if (textPart !== undefined) {
      if (cell !== null) cell += cdata !== undefined ? cdata : decodeEntities(textPart);
      continue;
    }
    if (rawName === undefined) continue; // comment
    const name = rawName.toLowerCase();
    if (name === "table") {
      if (close) {
        depth--;
        if (depth === 0 && table) {
          tables.push(table);
          table = null;
        }
      } else if (!selfClose) {
        if (cell !== null) throw new InputError("a table is nested inside a table cell; put the monthly figures in a plain table");
        depth++;
        if (depth === 1) table = [];
      }
      continue;
    }
    if (depth !== 1 || !table) continue;
    if (name === "tr") {
      if (close) {
        if (row) table.push(row);
        row = null;
      } else row = [];
    } else if (name === "td" || name === "th") {
      if (close) {
        if (row && cell !== null) row.push(cell.replace(/[\s​]+/g, " ").trim());
        cell = null;
      } else {
        const span = /\b(colspan|rowspan)\s*=\s*["']?(\d+)/i.exec(attrs ?? "");
        if (span && Number(span[2]) > 1) throw new InputError(`the figures table has merged cells (${span[1]!.toLowerCase()}=${span[2]}); unmerge them`);
        cell = selfClose ? null : "";
        if (selfClose && row) row.push("");
      }
    } else if (cell !== null && BLOCK.has(name)) {
      cell += " ";
    }
  }
  return tables;
}

// ---------- validation ----------

export type FigureColumn = "month" | "revenue" | "units" | "transactions" | "cogs";

/** The columns the engine needs (business_period: period, revenue, units, transactions, cogs) and the header names accepted for each. */
export const COLUMNS: Record<FigureColumn, string[]> = {
  month: ["month", "period"],
  revenue: ["revenue", "sales", "turnover"],
  units: ["units", "units sold"],
  transactions: ["transactions", "tickets", "receipts"],
  cogs: ["cogs", "cost of goods sold", "cost of sales", "cost"],
};

const COLUMN_ORDER = Object.keys(COLUMNS) as FigureColumn[];

/** Header text -> column. Case, spaces and a trailing unit in brackets ("Revenue (EUR)", "Cost (€)") are ignored. */
export function columnOf(header: string): FigureColumn | null {
  const h = header.toLowerCase().replace(/\s*[([][^)\]]*[)\]]\s*$/, "").replace(/\s+/g, " ").trim();
  return COLUMN_ORDER.find((c) => COLUMNS[c].includes(h)) ?? null;
}

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const FULL_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "2025-03", "March 2025" or "Mar 2025" -> "2025-03"; anything else is null. */
export function monthOf(s: string): string | null {
  let y: number;
  let mo: number;
  let m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) {
    y = Number(m[1]);
    mo = Number(m[2]);
  } else if ((m = /^([a-z]+)\.?\s+(\d{4})$/i.exec(s))) {
    const name = m[1]!.toLowerCase();
    const i = FULL_MONTHS.indexOf(name) >= 0 ? FULL_MONTHS.indexOf(name) : MONTH_NAMES.indexOf(name);
    if (i < 0) return null;
    y = Number(m[2]);
    mo = i + 1;
  } else return null;
  if (mo < 1 || mo > 12 || y < 2000 || y > 2100) return null;
  return `${y}-${String(mo).padStart(2, "0")}`;
}

/**
 * A non-negative number written as 38471.21, 38,471.21, 38 471.21, optionally with a euro sign. European
 * separators are refused rather than guessed: "38471,21" (decimal comma) and "1.234" / "1.234.567" (dot as a
 * thousands separator) would otherwise be read a thousand times too small or too large.
 */
export function numberOf(s: string): { value: number } | { problem: string } {
  const t = s.replace(/^(?:€|EUR)\s*|\s*(?:€|EUR)$/gi, "").trim();
  if (t === "") return { problem: "is empty" };
  if (/^[-−–]\s*\d/.test(t)) return { problem: `"${s}" is negative` };
  if (/^\d{1,3}(?:\.\d{3})+$/.test(t)) {
    return { problem: `"${s}" is ambiguous (is the dot a thousands separator?); write it without thousands dots, or with two decimals` };
  }
  if (/^\d+(?:\.\d+)?$/.test(t) || /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t) || /^\d{1,3}(?: \d{3})+(?:\.\d+)?$/.test(t)) {
    return { value: Number(t.replace(/[, ]/g, "")) };
  }
  if (/^\d+,\d{1,2}$/.test(t) || /^\d{1,3}(?:[. ]\d{3})+,\d+$/.test(t)) return { problem: `"${s}" uses a decimal comma; write it with a decimal point` };
  return { problem: `"${s}" is not a number` };
}

export interface MonthRow {
  period: string;
  revenue: number;
  units: number;
  transactions: number;
  cogs: number;
}

export interface ParsedFigures {
  rows: MonthRow[];
  /** Rows with every cell empty (spacer rows); reported, never treated as zero. */
  empty_rows: number;
}

export const MAX_MONTHS = 240;
const MAX_PROBLEMS = 25;


/**
 * Finds the figures table on the page and validates it. Every problem is collected (row numbers count the header
 * as row 1, as on the page) and reported together; no value is defaulted, rounded or skipped.
 */
export function figuresFromStorage(storage: string): ParsedFigures {
  const tables = parseTables(storage).filter((t) => t.length > 0);
  const candidates = tables.filter((t) => t[0]!.some((h) => columnOf(h) === "month"));
  if (candidates.length === 0) {
    throw new InputError(
      tables.length === 0
        ? "the page has no table; add a table with the columns Month, Revenue, Units, Transactions, COGS"
        : `none of the ${tables.length} table(s) on the page has a Month column in its first row`,
    );
  }
  if (candidates.length > 1) throw new InputError(`the page has ${candidates.length} tables with a Month column; keep the monthly figures in exactly one table`);
  const [header, ...body] = candidates[0]!;
  const problems: string[] = [];

  const cols = header!.map(columnOf);
  header!.forEach((h, i) => {
    if (cols[i] === null) problems.push(`extra column "${h}" (allowed: ${COLUMN_ORDER.join(", ")})`);
  });
  for (const c of COLUMN_ORDER) {
    const n = cols.filter((x) => x === c).length;
    if (n === 0) problems.push(`missing column ${c} (header ${COLUMNS[c].map((x) => `"${x}"`).join(" or ")})`);
    if (n > 1) problems.push(`column ${c} appears ${n} times`);
  }
  if (problems.length) throw new InputError("the figures table header is not valid", problems);

  const at = (c: FigureColumn) => cols.indexOf(c);
  const rows: MonthRow[] = [];
  const seen = new Map<string, number>();
  let empty = 0;
  body.forEach((cells, i) => {
    const rowNo = i + 2;
    if (cells.every((c) => c === "")) {
      empty++;
      return;
    }
    if (cells.length !== header!.length) {
      problems.push(`row ${rowNo}: ${cells.length} cells, the header has ${header!.length}`);
      return;
    }
    const rawMonth = cells[at("month")]!;
    const period = monthOf(rawMonth);
    const where = `row ${rowNo}${period ? ` (${period})` : ""}`;
    if (!period) problems.push(`row ${rowNo}: month "${rawMonth}" is not a month; write 2025-03 or March 2025`);
    else if (seen.has(period)) problems.push(`${where}: duplicate month, also in row ${seen.get(period)}`);
    else seen.set(period, rowNo);
    const values: Partial<Record<FigureColumn, number>> = {};
    for (const c of ["revenue", "units", "transactions", "cogs"] as const) {
      const r = numberOf(cells[at(c)]!);
      if ("problem" in r) problems.push(`${where}: ${c} ${r.problem}`);
      else if ((c === "units" || c === "transactions") && !Number.isInteger(r.value)) problems.push(`${where}: ${c} "${cells[at(c)]}" must be a whole number`);
      else values[c] = r.value;
    }
    if (period && Object.keys(values).length === 4) rows.push({ period, revenue: values.revenue!, units: values.units!, transactions: values.transactions!, cogs: values.cogs! });
  });

  if (body.length - empty === 0) problems.push("the table has a header but no monthly rows");
  if (seen.size > MAX_MONTHS) problems.push(`the table has ${seen.size} months; at most ${MAX_MONTHS} are supported`);
  if (problems.length === 0) {
    rows.sort((a, b) => (a.period < b.period ? -1 : 1));
    for (let i = 1; i < rows.length; i++) {
      const expected = shiftPeriod(rows[i - 1]!.period, 1);
      if (rows[i]!.period !== expected) problems.push(`months ${expected} to ${shiftPeriod(rows[i]!.period, -1)} are missing; the months must be consecutive`);
    }
  }
  if (problems.length) {
    const shown = problems.slice(0, MAX_PROBLEMS);
    if (problems.length > MAX_PROBLEMS) shown.push(`... and ${problems.length - MAX_PROBLEMS} more`);
    throw new InputError(`the figures table has ${problems.length} problem(s); nothing was loaded`, shown);
  }
  return { rows, empty_rows: empty };
}

// ---------- datasets in storage ----------

export interface OwnerDataset {
  business: { business_id: string; name: string; city: string; nace: string; sector: string; synthetic: false };
  source: { kind: "confluence-page"; page_id: string; title: string; version: number | null; loaded_at: string };
  rows: MonthRow[];
}

export const businessIdForPage = (pageId: string): string => `confluence-${pageId}`;

export class DatasetStore {
  constructor(private kv: KeyValueStore) {}

  async get(businessId: string): Promise<OwnerDataset | undefined> {
    return this.kv.get<OwnerDataset>(KEYS.dataset(businessId));
  }

  async ids(): Promise<string[]> {
    return (await this.kv.get<string[]>(KEYS.datasets)) ?? [];
  }

  async all(): Promise<OwnerDataset[]> {
    const out: OwnerDataset[] = [];
    for (const id of await this.ids()) {
      const d = await this.get(id);
      if (d) out.push(d);
    }
    return out;
  }

  async put(d: OwnerDataset): Promise<void> {
    await this.kv.set(KEYS.dataset(d.business.business_id), d);
    const ids = await this.ids();
    if (!ids.includes(d.business.business_id)) await this.kv.set(KEYS.datasets, [...ids, d.business.business_id]);
  }
}
