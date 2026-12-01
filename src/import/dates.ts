/**
 * Reading the date column of a price file into `YYYY-MM-DD`.
 *
 * Supported shapes (any trailing time such as `00:00:00 UTC` or `T12:00Z` is
 * ignored, and the calendar date is taken as written, without time-zone shifts):
 * - `2026-11-01`, `2026/11/01`, `2026.11.01`
 * - `01/11/2026`, `11-01-2026`, `01.11.2026` (day/month order detected per file)
 * - `Nov 1, 2026`, `November 01 2026`, `1 Nov 2026`, `01-Nov-2026`
 * - Unix timestamps in seconds (10 digits) or milliseconds (13 digits), read in UTC
 */

import { isIsoDate, type IsoDate } from '../engine';

/** Order of the first two numbers in dates like `01/11/2026`. */
export type DateOrder = 'DMY' | 'MDY';

export type DateKind = 'ymd' | 'numeric' | 'named' | 'unix-s' | 'unix-ms';

const YMD = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/;
const NUMERIC = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T\s,].*)?$/;
const NAMED_MDY = /^([a-z]{3,9})\.?[\s-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s-]+(\d{4})(?:[T\s,].*)?$/i;
const NAMED_DMY = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4})(?:[T\s,].*)?$/i;
const UNIX_S = /^\d{10}(?:\.\d+)?$/;
const UNIX_MS = /^\d{13}$/;

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
];

/** 1-12 for a full or 3-letter English month name (plus "Sept"), else null. */
function monthFromName(name: string): number | null {
  const lower = name.toLowerCase();
  const index = MONTHS.findIndex(
    (m) => m === lower || m.slice(0, 3) === lower || (lower === 'sept' && m === 'september'),
  );
  return index >= 0 ? index + 1 : null;
}

function iso(y: number, m: number, d: number): IsoDate | null {
  const value = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isIsoDate(value) ? value : null;
}

function strip(raw: string): string {
  return raw.trim().replace(/^"|"$/g, '');
}

/** Which shape a value has, or null when it matches none. */
export function classifyDate(raw: string): DateKind | null {
  const value = strip(raw);
  if (YMD.test(value)) return 'ymd';
  if (NUMERIC.test(value)) return 'numeric';
  if (UNIX_MS.test(value)) return 'unix-ms';
  if (UNIX_S.test(value)) return 'unix-s';
  const named = NAMED_MDY.exec(value) ?? NAMED_DMY.exec(value);
  if (named) {
    const name = /^\d/.test(named[1]!) ? named[2]! : named[1]!;
    if (monthFromName(name) !== null) return 'named';
  }
  return null;
}

/**
 * Parses one date. `order` is needed only for `numeric` dates like `01/11/2026`;
 * without it they return null. Returns null for anything unreadable or for a
 * date that does not exist (`2026-02-30`).
 */
export function parseDate(raw: string, order: DateOrder | null): IsoDate | null {
  const value = strip(raw);
  let m = YMD.exec(value);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));

  m = NUMERIC.exec(value);
  if (m) {
    if (order === null) return null;
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    return order === 'DMY' ? iso(y, b, a) : iso(y, a, b);
  }

  if (UNIX_MS.test(value) || UNIX_S.test(value)) {
    const ms = UNIX_MS.test(value) ? Number(value) : Math.floor(Number(value) * 1000);
    return new Date(ms).toISOString().slice(0, 10);
  }

  m = NAMED_MDY.exec(value);
  if (m) {
    const month = monthFromName(m[1]!);
    return month === null ? null : iso(Number(m[3]), month, Number(m[2]));
  }
  m = NAMED_DMY.exec(value);
  if (m) {
    const month = monthFromName(m[2]!);
    return month === null ? null : iso(Number(m[3]), month, Number(m[1]));
  }
  return null;
}

export type DateOrderDetection =
  | { ok: true; order: DateOrder | null; guessed: false }
  | { ok: true; order: DateOrder; guessed: true; reason: string }
  | { ok: false; message: string };

function outOfOrderCount(dates: readonly (IsoDate | null)[]): number {
  const present = dates.filter((d): d is IsoDate => d !== null);
  let up = 0;
  let down = 0;
  for (let i = 1; i < present.length; i++) {
    if (present[i]! < present[i - 1]!) up++;
    if (present[i]! > present[i - 1]!) down++;
  }
  return Math.min(up, down);
}

/**
 * Decides day/month order for numeric dates like `01/11/2026`, in this order:
 * 1. A value with a first number over 12 means DMY; a second number over 12 means MDY.
 *    Both at once is an error.
 * 2. Otherwise, the order under which the rows (in file order) are sorted,
 *    ascending or descending, wins. This is a guess and is reported as one.
 * 3. Otherwise, dot-separated dates (`01.11.2026`) are read day-first, as is
 *    the convention wherever that style is used. Also a reported guess.
 * 4. Otherwise (e.g. `01/02/2026` alone) it is an error asking for an
 *    explicit `dateOrder`.
 * Returns `order: null` when the column has no numeric dates at all.
 */
export function detectDateOrder(values: readonly string[]): DateOrderDetection {
  const numeric = values.map(strip).filter((v) => NUMERIC.test(v));
  if (numeric.length === 0) return { ok: true, order: null, guessed: false };

  let dmy = false;
  let mdy = false;
  for (const v of numeric) {
    const [, a, b] = NUMERIC.exec(v)!;
    if (Number(a) > 12) dmy = true;
    if (Number(b) > 12) mdy = true;
  }
  if (dmy && mdy) {
    return {
      ok: false,
      message:
        'Dates mix day-first (31/01/2026) and month-first (01/31/2026) styles, so they ' +
        "can't be read reliably.",
    };
  }
  if (dmy) return { ok: true, order: 'DMY', guessed: false };
  if (mdy) return { ok: true, order: 'MDY', guessed: false };

  const dmyDisorder = outOfOrderCount(numeric.map((v) => parseDate(v, 'DMY')));
  const mdyDisorder = outOfOrderCount(numeric.map((v) => parseDate(v, 'MDY')));
  const sortedReason = 'that keeps the rows in date order';
  if (dmyDisorder < mdyDisorder) return { ok: true, order: 'DMY', guessed: true, reason: sortedReason };
  if (mdyDisorder < dmyDisorder) return { ok: true, order: 'MDY', guessed: true, reason: sortedReason };
  if (numeric.every((v) => /^\d{1,2}\.\d{1,2}\./.test(v))) {
    return { ok: true, order: 'DMY', guessed: true, reason: 'dates written with dots are day-first by convention' };
  }
  return {
    ok: false,
    message:
      `Can't tell whether dates like "${numeric[0]}" are day-first or month-first. ` +
      "Pass dateOrder: 'DMY' or 'MDY'.",
  };
}

const FORMAT_LABELS: Record<DateKind, string> = {
  ymd: 'YYYY-MM-DD',
  numeric: '',
  named: 'month name (e.g. Nov 1, 2026)',
  'unix-s': 'Unix timestamp (seconds)',
  'unix-ms': 'Unix timestamp (milliseconds)',
};

/** Human-readable label for the most common date shape in a column. */
export function describeDateFormat(kind: DateKind, order: DateOrder | null): string {
  if (kind === 'numeric') return order === 'MDY' ? 'MM/DD/YYYY' : 'DD/MM/YYYY';
  return FORMAT_LABELS[kind];
}
