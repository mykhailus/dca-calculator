/**
 * Reading prices written with thousands separators and either `.` or `,` as
 * the decimal mark: `1,234.56`, `1.234,56`, `1 234,56`, `1'234.56`, `$1,234`.
 *
 * One file uses one convention, so the decimal mark is decided for the whole
 * column first (see {@link detectDecimalMark}), then every value is read with it.
 */

export type DecimalMark = '.' | ',';

/** Currency symbols/codes, spaces (incl. no-break/thin) and apostrophes we drop. */
const NOISE = /[\s\u00a0\u202f'’$€£¥₿]|USD|EUR|GBP/gi;

function clean(raw: string): string {
  return raw.trim().replace(NOISE, '');
}

/**
 * Evidence one value gives about the decimal mark, or null when it says nothing.
 * - Both `.` and `,` present: the last one is the decimal mark (`1.234,5` -> `,`).
 * - One mark, used more than once: it is a thousands separator, so the other is decimal.
 * - One mark, used once, NOT followed by exactly 3 digits: it is the decimal mark.
 * - One mark, used once, followed by exactly 3 digits (`1,234`): ambiguous.
 */
function evidence(value: string): DecimalMark | null {
  const lastDot = value.lastIndexOf('.');
  const lastComma = value.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) return lastDot > lastComma ? '.' : ',';
  const mark: DecimalMark | null = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
  if (mark === null) return null;
  const count = value.split(mark).length - 1;
  if (count > 1) return mark === '.' ? ',' : '.';
  const digitsAfter = value.length - value.indexOf(mark) - 1;
  return digitsAfter === 3 ? null : mark;
}

export type DecimalDetection =
  | { ok: true; mark: DecimalMark; guessed: boolean }
  | { ok: false; message: string };

/**
 * Decides the decimal mark from all values of a column.
 * When no value settles it (every value looks like `1,234` or has no mark),
 * defaults to `.` and reports `guessed: true`.
 */
export function detectDecimalMark(values: readonly string[]): DecimalDetection {
  let dot = 0;
  let comma = 0;
  for (const raw of values) {
    const e = evidence(clean(raw));
    if (e === '.') dot++;
    else if (e === ',') comma++;
  }
  if (dot > 0 && comma > 0) {
    return {
      ok: false,
      message:
        `Prices mix "." and "," as the decimal mark (${dot} values look like 1,234.56 ` +
        `and ${comma} look like 1.234,56), so they can't be read reliably.`,
    };
  }
  if (comma > 0) return { ok: true, mark: ',', guessed: false };
  return { ok: true, mark: '.', guessed: dot === 0 };
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/**
 * Parses one value using the column's decimal mark. Returns NaN when the text
 * is not a number (letters, misplaced separators, empty).
 */
export function parseNumber(raw: string, mark: DecimalMark): number {
  let value = clean(raw);
  if (value === '') return NaN;
  const thousands = mark === '.' ? ',' : '.';
  // Thousands groups must be 3 digits: "1,234,567" is fine, "12,34" is not.
  const parts = value.split(thousands);
  if (parts.length > 1) {
    const groupsOk = parts.slice(1).every((p, i, rest) => {
      const digits = i === rest.length - 1 ? p.split(mark)[0]! : p;
      return /^\d{3}$/.test(digits);
    });
    if (!groupsOk || !/\d$/.test(parts[0]!)) return NaN;
    value = parts.join('');
  }
  if (mark === ',') value = value.replace(',', '.');
  return NUMBER.test(value) ? Number(value) : NaN;
}
