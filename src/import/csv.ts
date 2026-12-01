import Papa from 'papaparse';
import type { PricePoint } from '../engine';
import {
  classifyDate,
  describeDateFormat,
  detectDateOrder,
  parseDate,
  type DateKind,
  type DateOrder,
} from './dates';
import { detectDecimalMark, parseNumber, type DecimalMark } from './numbers';

/** A column picked by its header text (case and punctuation ignored) or 0-based index. */
export type ColumnRef = string | number;

export interface PriceCsvOptions {
  /** Override date column detection. */
  dateColumn?: ColumnRef;
  /** Override close-price column detection. */
  priceColumn?: ColumnRef;
  /** Override day/month order for dates like `01/11/2026`. */
  dateOrder?: DateOrder;
  /** Override the decimal mark for prices. */
  decimalMark?: DecimalMark;
}

/** A data row that was skipped, with the 1-based line number in the file. */
export interface RowIssue {
  line: number;
  message: string;
}

export interface PriceCsvResult {
  /** Valid prices, sorted by date, one per date. Ready for `simulateDca`. */
  prices: PricePoint[];
  /** Header text of the columns used (`column 1`, ... when the file has no header). */
  columns: { date: string; price: string };
  /** Detected date format, e.g. `YYYY-MM-DD` or `DD/MM/YYYY`. */
  dateFormat: string;
  decimalMark: DecimalMark;
  /** Number of non-empty data rows read, including skipped ones. */
  rowCount: number;
  /** Rows that were skipped and why. */
  issues: RowIssue[];
  /** Guesses the importer made that a person may want to check. */
  notes: string[];
}

/** The file as a whole can't be imported. The message is meant for the end user. */
export class PriceCsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PriceCsvError';
  }
}

function normalize(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Lower rank = better match. Null = not a candidate. */
function dateHeaderRank(h: string): number | null {
  // English plus a few common export languages (datum, fecha, data).
  if (['date', 'day', 'datetime', 'timestamp', 'time', 'snappedat', 'datum', 'fecha', 'data'].includes(h)) {
    return 0;
  }
  if (h.includes('date')) return 1;
  if (h.includes('time') || h.includes('period')) return 2;
  return null;
}

function priceHeaderRank(h: string): number | null {
  // English plus a few common export languages (Schluss/Schlusskurs, cierre, chiusura).
  if (['close', 'closeprice', 'closingprice', 'closelast', 'schlusskurs', 'schluss', 'cierre', 'chiusura'].includes(h)) {
    return 0;
  }
  if (h.includes('close') && !h.includes('adj')) return 1;
  if (h.includes('close')) return 2; // "Adj Close" only when there is no plain close
  if (h === 'price' || h === 'last' || h === 'lastprice') return 3;
  if (h.includes('price')) return 4;
  return null;
}

function pickByHeader(
  headers: readonly string[],
  rank: (h: string) => number | null,
  exclude: number | null,
  what: string,
): number | null {
  let best: number | null = null;
  let picks: number[] = [];
  headers.forEach((header, i) => {
    if (i === exclude) return;
    const r = rank(normalize(header));
    if (r === null) return;
    if (best === null || r < best) {
      best = r;
      picks = [i];
    } else if (r === best) {
      picks.push(i);
    }
  });
  if (picks.length > 1) {
    const names = picks.map((i) => `"${headers[i]}"`).join(', ');
    throw new PriceCsvError(
      `More than one column could be the ${what}: ${names}. Choose one with the ${what === 'date' ? 'dateColumn' : 'priceColumn'} option.`,
    );
  }
  return picks[0] ?? null;
}

function share(values: readonly string[], test: (v: string) => boolean): number {
  const present = values.filter((v) => v.trim() !== '');
  if (present.length === 0) return 0;
  return present.filter(test).length / present.length;
}

function resolveRef(ref: ColumnRef, headers: readonly string[], what: string): number {
  if (typeof ref === 'number') {
    if (Number.isInteger(ref) && ref >= 0 && ref < headers.length) return ref;
    throw new PriceCsvError(`The ${what} column number ${ref} doesn't exist; the file has ${headers.length} columns.`);
  }
  const index = headers.findIndex((h) => normalize(h) === normalize(ref));
  if (index < 0) {
    throw new PriceCsvError(
      `There is no "${ref}" column. Columns found: ${headers.map((h) => `"${h}"`).join(', ')}.`,
    );
  }
  return index;
}

const DELIMITERS = [';', '\t', '|', ','] as const;

/**
 * Picks the delimiter that splits the first lines into the same number (> 1)
 * of fields. Semicolon, tab and pipe win ties over comma, because a comma can
 * also be a decimal or thousands mark inside values (`1,5` or `1,234.5`).
 * Falls back to comma.
 */
function detectDelimiter(text: string): string {
  const preview = text.split(/\r?\n/).filter((l) => l.trim() !== '').slice(0, 20).join('\n');
  for (const delimiter of DELIMITERS) {
    const rows = Papa.parse<string[]>(preview, { delimiter }).data;
    const counts = new Set(rows.map((r) => r.length));
    if (counts.size === 1 && rows[0]!.length > 1) return delimiter;
  }
  return ',';
}

/**
 * Reads a historical price CSV into `PricePoint`s.
 *
 * Detects the delimiter (comma, semicolon, tab, pipe), the header row, the
 * date and close-price columns, the date format and the decimal mark.
 * Rows it can't read (bad date, empty or non-positive price, duplicate date)
 * are skipped and listed in `issues`; the file is rejected with a
 * `PriceCsvError` only when nothing usable is left or a choice is ambiguous.
 *
 * Line numbers in issues assume no quoted field spans several lines.
 */
export function parsePriceCsv(text: string, options: PriceCsvOptions = {}): PriceCsvResult {
  const clean = text.replace(/^\uFEFF/, '');
  const parsed = Papa.parse<string[]>(clean, { skipEmptyLines: false, delimiter: detectDelimiter(clean) });
  const quoteError = parsed.errors.find((e) => e.type === 'Quotes');
  if (quoteError) {
    const line = (quoteError.row ?? 0) + 1;
    throw new PriceCsvError(`Line ${line}: a quoted value is never closed, so the rest of the file can't be read.`);
  }

  const lines = parsed.data
    .map((cells, i) => ({ line: i + 1, cells }))
    .filter(({ cells }) => cells.some((c) => c.trim() !== ''));
  if (lines.length === 0) throw new PriceCsvError('The file is empty.');

  const first = lines[0]!.cells;
  const hasHeader = !first.some((c) => classifyDate(c) !== null);
  const width = Math.max(...lines.map((l) => l.cells.length));
  const headers = hasHeader
    ? Array.from({ length: width }, (_, i) => first[i]?.trim() || `column ${i + 1}`)
    : Array.from({ length: width }, (_, i) => `column ${i + 1}`);
  const rows = hasHeader ? lines.slice(1) : lines;
  if (rows.length === 0) throw new PriceCsvError('The file has a header row but no data rows.');

  const notes: string[] = [];
  if (!hasHeader) notes.push('The first row looks like data, so the file was read as having no header row.');

  const column = (i: number) => rows.map((r) => r.cells[i] ?? '');

  // Date column: option, then header name, then the first column full of dates.
  let dateCol =
    options.dateColumn !== undefined
      ? resolveRef(options.dateColumn, headers, 'date')
      : hasHeader
        ? pickByHeader(headers, dateHeaderRank, null, 'date')
        : null;
  if (dateCol === null) {
    dateCol = headers.findIndex((_, i) => share(column(i), (v) => classifyDate(v) !== null) >= 0.8);
    if (dateCol < 0) {
      throw new PriceCsvError(
        `Couldn't find a date column. Columns found: ${headers.map((h) => `"${h}"`).join(', ')}. ` +
          'Choose one with the dateColumn option.',
      );
    }
    if (hasHeader) notes.push(`No column is named like a date, so "${headers[dateCol]}" was used because it holds dates.`);
  }

  // Price column: option, then header name, then the only other numeric column.
  let priceCol =
    options.priceColumn !== undefined
      ? resolveRef(options.priceColumn, headers, 'price')
      : hasHeader
        ? pickByHeader(headers, priceHeaderRank, dateCol, 'close price')
        : null;
  if (priceCol === null) {
    const numeric = headers
      .map((_, i) => i)
      .filter((i) => i !== dateCol && share(column(i), (v) => !Number.isNaN(parseNumber(v, '.')) || !Number.isNaN(parseNumber(v, ','))) >= 0.8);
    if (numeric.length !== 1) {
      const found = numeric.length === 0 ? 'no column with numbers' : `several numeric columns (${numeric.map((i) => `"${headers[i]}"`).join(', ')})`;
      throw new PriceCsvError(
        `Couldn't tell which column is the close price: there is ${found}. Choose one with the priceColumn option.`,
      );
    }
    priceCol = numeric[0]!;
    if (hasHeader) notes.push(`No column is named like a close price, so "${headers[priceCol]}", the only numeric column, was used.`);
  }
  if (priceCol === dateCol) throw new PriceCsvError('The date and price columns must be different.');

  // Date order and decimal mark are decided once for the whole file.
  const dateValues = column(dateCol);
  let dateOrder: DateOrder | null = options.dateOrder ?? null;
  if (dateOrder === null) {
    const detected = detectDateOrder(dateValues);
    if (!detected.ok) throw new PriceCsvError(detected.message);
    dateOrder = detected.order;
    if (detected.guessed) {
      notes.push(
        `Dates like "${dateValues.find((v) => classifyDate(v) === 'numeric')}" could be day-first or month-first; ` +
          `read as ${dateOrder === 'DMY' ? 'day-first' : 'month-first'} because ${detected.reason}.`,
      );
    }
  }

  let decimalMark: DecimalMark;
  if (options.decimalMark) {
    decimalMark = options.decimalMark;
  } else {
    const detected = detectDecimalMark(column(priceCol));
    if (!detected.ok) throw new PriceCsvError(detected.message);
    decimalMark = detected.mark;
    if (detected.guessed && column(priceCol).some((v) => /\d[.,]\d{3}(?!\d)/.test(v))) {
      notes.push('Prices like "1,234" could use either mark; "," was read as a thousands separator.');
    }
  }

  const dateHeader = headers[dateCol]!;
  const priceHeader = headers[priceCol]!;
  const issues: RowIssue[] = [];
  const seen = new Map<string, number>();
  const prices: PricePoint[] = [];
  const kinds = new Map<DateKind, number>();

  for (const { line, cells } of rows) {
    const rawDate = (cells[dateCol] ?? '').trim();
    const rawPrice = (cells[priceCol] ?? '').trim();
    if (rawDate === '') {
      issues.push({ line, message: `${dateHeader} is empty.` });
      continue;
    }
    const date = parseDate(rawDate, dateOrder);
    if (date === null) {
      issues.push({ line, message: `Can't read "${rawDate}" as a date.` });
      continue;
    }
    if (rawPrice === '') {
      issues.push({ line, message: `${priceHeader} is empty.` });
      continue;
    }
    const price = parseNumber(rawPrice, decimalMark);
    if (Number.isNaN(price)) {
      issues.push({ line, message: `Can't read "${rawPrice}" as a price.` });
      continue;
    }
    if (!Number.isFinite(price) || price <= 0) {
      issues.push({ line, message: `Price "${rawPrice}" must be greater than zero.` });
      continue;
    }
    const earlier = seen.get(date);
    if (earlier !== undefined) {
      issues.push({ line, message: `${date} already appears on line ${earlier}; this row was skipped.` });
      continue;
    }
    seen.set(date, line);
    const kind = classifyDate(rawDate)!;
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    prices.push({ date, price });
  }

  if (prices.length === 0) {
    const examples = issues.slice(0, 3).map((i) => `line ${i.line}: ${i.message}`).join('; ');
    throw new PriceCsvError(`No usable prices in the file (${examples}).`);
  }

  prices.sort((a, b) => (a.date < b.date ? -1 : 1));
  const mainKind = [...kinds.entries()].sort((a, b) => b[1] - a[1])[0]![0];

  return {
    prices,
    columns: { date: dateHeader, price: priceHeader },
    dateFormat: describeDateFormat(mainKind, dateOrder),
    decimalMark,
    rowCount: rows.length,
    issues,
    notes,
  };
}

/** Reads a `File` from an `<input type="file">` and parses it with {@link parsePriceCsv}. */
export async function readPriceCsvFile(file: Blob, options?: PriceCsvOptions): Promise<PriceCsvResult> {
  return parsePriceCsv(await file.text(), options);
}
