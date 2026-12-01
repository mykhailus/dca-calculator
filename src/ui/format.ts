const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const units = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 8 });
const plainPrice = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** `1234.5` → `1,234.50`. No currency symbol: the CSV doesn't say which currency it is. */
export function formatMoney(n: number): string {
  return money.format(n);
}

/** Signed money, `+1,234.50` / `−12.00`. */
export function formatSignedMoney(n: number): string {
  if (n > 0) return `+${money.format(n)}`;
  if (n < 0) return `−${money.format(-n)}`;
  return money.format(0);
}

/** Short axis label, `12.3K`. */
export function formatCompact(n: number): string {
  return compact.format(n);
}

export function formatUnits(n: number): string {
  return units.format(n);
}

export function formatPrice(n: number): string {
  return plainPrice.format(n);
}

/** Fraction to signed percent: `0.1234` → `+12.34%`. Null → `n/a`. */
export function formatPct(fraction: number | null): string {
  if (fraction === null) return 'n/a';
  const pct = fraction * 100;
  const text = `${Math.abs(pct).toFixed(2)}%`;
  if (pct > 0) return `+${text}`;
  if (pct < 0) return `−${text}`;
  return text;
}
