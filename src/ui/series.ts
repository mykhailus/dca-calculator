import type { DcaResult, IsoDate, PricePoint } from '../engine';

export interface SeriesPoint {
  date: IsoDate;
  /** Money put in up to and including this date. */
  invested: number;
  /** Units held at the end of this date, valued at this date's price. */
  value: number;
}

/**
 * Day-by-day portfolio value against amount invested, one point per trading
 * date between startDate and endDate (inclusive). Buys count from the trading
 * date they actually happened on.
 */
export function buildValueSeries(
  prices: readonly PricePoint[],
  result: DcaResult,
  startDate: IsoDate,
  endDate: IsoDate,
): SeriesPoint[] {
  const sorted = [...prices]
    .filter((p) => p.date >= startDate && p.date <= endDate)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const buys = [...result.buys].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const series: SeriesPoint[] = [];
  let next = 0;
  let invested = 0;
  let units = 0;
  for (const point of sorted) {
    while (next < buys.length && buys[next]!.date <= point.date) {
      invested += buys[next]!.amount;
      units += buys[next]!.units;
      next++;
    }
    series.push({ date: point.date, invested, value: units * point.price });
  }
  return series;
}
