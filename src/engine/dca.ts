import { addDays, addMonths, isIsoDate, type IsoDate } from './dates';

export type Frequency = 'daily' | 'weekly' | 'monthly';

export interface PricePoint {
  /** Trading date, `YYYY-MM-DD`. */
  date: IsoDate;
  /** Closing price on that date; must be a positive finite number. */
  price: number;
}

export interface DcaInput {
  /** Historical prices. Order does not matter; dates must be unique. */
  prices: readonly PricePoint[];
  /** Amount of money invested on each buy; must be positive. */
  amountPerBuy: number;
  frequency: Frequency;
  /** First day of the plan (inclusive), `YYYY-MM-DD`. */
  startDate: IsoDate;
  /** Last day of the plan (inclusive), `YYYY-MM-DD`. */
  endDate: IsoDate;
}

export interface Buy {
  /** The date the schedule asked for. */
  scheduledDate: IsoDate;
  /** The trading date the buy actually happened (same day or next trading day). */
  date: IsoDate;
  price: number;
  amount: number;
  units: number;
}

export interface DcaResult {
  buys: Buy[];
  unitsHeld: number;
  totalInvested: number;
  /** Units held valued at `valuationPrice`. */
  finalValue: number;
  /** finalValue - totalInvested. */
  returnAmount: number;
  /** returnAmount / totalInvested, as a fraction (0.25 = +25%). Null when nothing was invested. */
  returnPct: number | null;
  /** totalInvested / unitsHeld. Null when nothing was bought. */
  averageCost: number | null;
  /** Last trading date on or before endDate, used to value the holdings. Null if none. */
  valuationDate: IsoDate | null;
  valuationPrice: number | null;
}

function validate(input: DcaInput): PricePoint[] {
  const { prices, amountPerBuy, frequency, startDate, endDate } = input;

  if (!Number.isFinite(amountPerBuy) || amountPerBuy <= 0) {
    throw new RangeError('amountPerBuy must be a positive number');
  }
  if (frequency !== 'daily' && frequency !== 'weekly' && frequency !== 'monthly') {
    throw new RangeError(`Unknown frequency "${String(frequency)}"`);
  }
  if (!isIsoDate(startDate)) throw new RangeError(`Invalid startDate "${startDate}"`);
  if (!isIsoDate(endDate)) throw new RangeError(`Invalid endDate "${endDate}"`);
  if (startDate > endDate) throw new RangeError('startDate must not be after endDate');

  const sorted = [...prices].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (let i = 0; i < sorted.length; i++) {
    const point = sorted[i]!;
    if (!isIsoDate(point.date)) throw new RangeError(`Invalid price date "${point.date}"`);
    if (!Number.isFinite(point.price) || point.price <= 0) {
      throw new RangeError(`Price on ${point.date} must be a positive number`);
    }
    if (i > 0 && sorted[i - 1]!.date === point.date) {
      throw new RangeError(`Duplicate price date ${point.date}`);
    }
  }
  return sorted;
}

/**
 * Scheduled buy dates between start and end, inclusive.
 * Daily plans buy on every trading day in the series, so weekends and
 * holidays don't pile up onto the next trading day.
 * Weekly plans step 7 days from the start date. Monthly plans keep the start
 * date's day of month, clamped to the month's last day.
 */
function scheduleDates(
  frequency: Frequency,
  startDate: IsoDate,
  endDate: IsoDate,
  tradingDates: readonly IsoDate[],
): IsoDate[] {
  if (frequency === 'daily') {
    return tradingDates.filter((d) => d >= startDate && d <= endDate);
  }
  const dates: IsoDate[] = [];
  for (let k = 0; ; k++) {
    const date = frequency === 'weekly' ? addDays(startDate, 7 * k) : addMonths(startDate, k);
    if (date > endDate) break;
    dates.push(date);
  }
  return dates;
}

/** Index of the first point whose date is >= `date`, or `points.length` if none. */
function firstOnOrAfter(points: readonly PricePoint[], date: IsoDate): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid]!.date < date) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Simulates a dollar-cost averaging plan over historical prices.
 *
 * A buy whose scheduled date has no price uses the next trading day's price.
 * If that next trading day falls after endDate (or the data ends), the buy is
 * skipped. Holdings are valued at the last price on or before endDate.
 * Pure: does not mutate its input and has no side effects.
 */
export function simulateDca(input: DcaInput): DcaResult {
  const prices = validate(input);
  const { amountPerBuy, frequency, startDate, endDate } = input;

  const scheduled = scheduleDates(
    frequency,
    startDate,
    endDate,
    prices.map((p) => p.date),
  );

  const buys: Buy[] = [];
  for (const scheduledDate of scheduled) {
    const point = prices[firstOnOrAfter(prices, scheduledDate)];
    if (!point || point.date > endDate) continue;
    buys.push({
      scheduledDate,
      date: point.date,
      price: point.price,
      amount: amountPerBuy,
      units: amountPerBuy / point.price,
    });
  }

  const unitsHeld = buys.reduce((sum, b) => sum + b.units, 0);
  const totalInvested = buys.length * amountPerBuy;

  const afterEnd = firstOnOrAfter(prices, addDays(endDate, 1));
  const valuationPoint = afterEnd > 0 ? prices[afterEnd - 1]! : null;
  const valuationPrice = valuationPoint?.price ?? null;
  const finalValue = valuationPrice === null ? 0 : unitsHeld * valuationPrice;
  const returnAmount = finalValue - totalInvested;

  return {
    buys,
    unitsHeld,
    totalInvested,
    finalValue,
    returnAmount,
    returnPct: totalInvested > 0 ? returnAmount / totalInvested : null,
    averageCost: unitsHeld > 0 ? totalInvested / unitsHeld : null,
    valuationDate: valuationPoint?.date ?? null,
    valuationPrice,
  };
}
