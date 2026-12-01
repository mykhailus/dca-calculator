import { describe, expect, it } from 'vitest';
import { simulateDca, type DcaInput, type PricePoint } from './dca';

// Small hand-built series so the expected numbers can be checked by hand.
// Real price data comes from the project's CSV once the loader exists.

/** Prices for every calendar day in [start, end], all equal to `price`. */
function flat(start: string, days: number, price: number): PricePoint[] {
  const out: PricePoint[] = [];
  const base = Date.UTC(
    Number(start.slice(0, 4)),
    Number(start.slice(5, 7)) - 1,
    Number(start.slice(8, 10)),
  );
  for (let i = 0; i < days; i++) {
    out.push({ date: new Date(base + i * 86_400_000).toISOString().slice(0, 10), price });
  }
  return out;
}

function input(overrides: Partial<DcaInput>): DcaInput {
  return {
    prices: [],
    amountPerBuy: 100,
    frequency: 'weekly',
    startDate: '2024-01-01',
    endDate: '2024-01-31',
    ...overrides,
  };
}

describe('simulateDca: core math', () => {
  it('computes units, invested, value, return and average cost', () => {
    const prices: PricePoint[] = [
      { date: '2024-01-01', price: 10 },
      { date: '2024-01-08', price: 20 },
      { date: '2024-01-15', price: 5 },
      { date: '2024-01-22', price: 10 },
    ];
    const r = simulateDca(input({ prices, startDate: '2024-01-01', endDate: '2024-01-22' }));

    expect(r.buys.map((b) => b.date)).toEqual(['2024-01-01', '2024-01-08', '2024-01-15', '2024-01-22']);
    // 10 + 5 + 20 + 10 units
    expect(r.unitsHeld).toBeCloseTo(45);
    expect(r.totalInvested).toBe(400);
    expect(r.finalValue).toBeCloseTo(450);
    expect(r.returnAmount).toBeCloseTo(50);
    expect(r.returnPct).toBeCloseTo(0.125);
    expect(r.averageCost).toBeCloseTo(400 / 45);
    expect(r.valuationDate).toBe('2024-01-22');
    expect(r.valuationPrice).toBe(10);
  });

  it('average cost is the harmonic mean of buy prices', () => {
    const prices: PricePoint[] = [
      { date: '2024-01-01', price: 50 },
      { date: '2024-02-01', price: 100 },
    ];
    const r = simulateDca(
      input({ prices, frequency: 'monthly', startDate: '2024-01-01', endDate: '2024-02-01' }),
    );
    // 2 units + 1 unit for 200 invested
    expect(r.averageCost).toBeCloseTo(200 / 3);
    expect(r.finalValue).toBeCloseTo(300);
  });

  it('reports a loss as a negative return', () => {
    const prices: PricePoint[] = [
      { date: '2024-01-01', price: 100 },
      { date: '2024-01-08', price: 50 },
    ];
    const r = simulateDca(input({ prices, startDate: '2024-01-01', endDate: '2024-01-08' }));
    expect(r.unitsHeld).toBeCloseTo(3);
    expect(r.finalValue).toBeCloseTo(150);
    expect(r.returnPct).toBeCloseTo(-0.25);
  });

  it('does not mutate the input price series', () => {
    const prices: PricePoint[] = [
      { date: '2024-01-08', price: 2 },
      { date: '2024-01-01', price: 1 },
    ];
    const snapshot = structuredClone(prices);
    simulateDca(input({ prices }));
    expect(prices).toEqual(snapshot);
  });

  it('accepts an unsorted series', () => {
    const prices: PricePoint[] = [
      { date: '2024-01-08', price: 20 },
      { date: '2024-01-01', price: 10 },
    ];
    const r = simulateDca(input({ prices, endDate: '2024-01-08' }));
    expect(r.buys.map((b) => b.price)).toEqual([10, 20]);
  });
});

describe('simulateDca: frequencies', () => {
  it('daily buys on every trading day in range', () => {
    const prices = flat('2024-01-01', 10, 1);
    const r = simulateDca(
      input({ prices, frequency: 'daily', startDate: '2024-01-03', endDate: '2024-01-07' }),
    );
    expect(r.buys.map((b) => b.date)).toEqual([
      '2024-01-03',
      '2024-01-04',
      '2024-01-05',
      '2024-01-06',
      '2024-01-07',
    ]);
  });

  it('daily does not stack weekend buys onto Monday', () => {
    // Fri 2024-01-05, then Mon 2024-01-08: no weekend data.
    const prices: PricePoint[] = [
      { date: '2024-01-05', price: 10 },
      { date: '2024-01-08', price: 10 },
    ];
    const r = simulateDca(
      input({ prices, frequency: 'daily', startDate: '2024-01-05', endDate: '2024-01-08' }),
    );
    expect(r.buys).toHaveLength(2);
    expect(r.totalInvested).toBe(200);
  });

  it('weekly steps 7 calendar days from the start date', () => {
    const prices = flat('2024-01-01', 31, 1);
    const r = simulateDca(input({ prices, frequency: 'weekly', startDate: '2024-01-03' }));
    expect(r.buys.map((b) => b.scheduledDate)).toEqual([
      '2024-01-03',
      '2024-01-10',
      '2024-01-17',
      '2024-01-24',
      '2024-01-31',
    ]);
  });

  it('monthly keeps the day of month and clamps short months', () => {
    const prices = flat('2024-01-01', 160, 1);
    const r = simulateDca(
      input({ prices, frequency: 'monthly', startDate: '2024-01-31', endDate: '2024-05-31' }),
    );
    expect(r.buys.map((b) => b.scheduledDate)).toEqual([
      '2024-01-31',
      '2024-02-29',
      '2024-03-31',
      '2024-04-30',
      '2024-05-31',
    ]);
  });

  it('includes a buy scheduled exactly on the end date', () => {
    const prices = flat('2024-01-01', 31, 1);
    const r = simulateDca(input({ prices, startDate: '2024-01-01', endDate: '2024-01-15' }));
    expect(r.buys.at(-1)?.date).toBe('2024-01-15');
  });
});

describe('simulateDca: missing prices', () => {
  it('uses the next trading day when the scheduled date has no price', () => {
    // 2024-01-06 is a Saturday; next trading day is Monday 2024-01-08.
    const prices: PricePoint[] = [
      { date: '2024-01-05', price: 10 },
      { date: '2024-01-08', price: 20 },
    ];
    const r = simulateDca(
      input({ prices, frequency: 'weekly', startDate: '2024-01-06', endDate: '2024-01-10' }),
    );
    expect(r.buys).toEqual([
      { scheduledDate: '2024-01-06', date: '2024-01-08', price: 20, amount: 100, units: 5 },
    ]);
  });

  it('skips a buy whose next trading day is after the end date', () => {
    const prices: PricePoint[] = [
      { date: '2024-01-01', price: 10 },
      { date: '2024-01-20', price: 10 },
    ];
    const r = simulateDca(input({ prices, startDate: '2024-01-01', endDate: '2024-01-14' }));
    // 2024-01-08 rolls to 01-20 (past end), so it is dropped. 01-01 buys.
    expect(r.buys.map((b) => b.scheduledDate)).toEqual(['2024-01-01']);
    expect(r.totalInvested).toBe(100);
  });

  it('skips buys after the data ends and values at the last available price', () => {
    const prices: PricePoint[] = [
      { date: '2024-01-01', price: 10 },
      { date: '2024-01-08', price: 40 },
    ];
    const r = simulateDca(input({ prices, startDate: '2024-01-01', endDate: '2024-01-31' }));
    expect(r.buys).toHaveLength(2);
    expect(r.valuationDate).toBe('2024-01-08');
    expect(r.finalValue).toBeCloseTo((10 + 2.5) * 40);
  });

  it('values holdings at the last price on or before the end date, ignoring later prices', () => {
    const prices: PricePoint[] = [
      { date: '2024-01-01', price: 10 },
      { date: '2024-01-05', price: 30 },
      { date: '2024-02-01', price: 1000 },
    ];
    const r = simulateDca(input({ prices, startDate: '2024-01-01', endDate: '2024-01-06' }));
    expect(r.valuationDate).toBe('2024-01-05');
    expect(r.finalValue).toBeCloseTo(10 * 30);
  });

  it('gives each scheduled buy its own entry when two roll onto the same day', () => {
    // A two-week data gap: 01-08 and 01-15 both roll to 01-16.
    const prices: PricePoint[] = [
      { date: '2024-01-01', price: 10 },
      { date: '2024-01-16', price: 10 },
    ];
    const r = simulateDca(input({ prices, startDate: '2024-01-01', endDate: '2024-01-20' }));
    expect(r.buys.map((b) => [b.scheduledDate, b.date])).toEqual([
      ['2024-01-01', '2024-01-01'],
      ['2024-01-08', '2024-01-16'],
      ['2024-01-15', '2024-01-16'],
    ]);
    expect(r.totalInvested).toBe(300);
  });
});

describe('simulateDca: empty results', () => {
  it('returns zeros and nulls when the series is empty', () => {
    const r = simulateDca(input({ prices: [] }));
    expect(r).toEqual({
      buys: [],
      unitsHeld: 0,
      totalInvested: 0,
      finalValue: 0,
      returnAmount: 0,
      returnPct: null,
      averageCost: null,
      valuationDate: null,
      valuationPrice: null,
    });
  });

  it('returns no buys when all prices are before the range', () => {
    const prices = flat('2023-01-01', 10, 5);
    const r = simulateDca(input({ prices }));
    expect(r.buys).toEqual([]);
    expect(r.averageCost).toBeNull();
    expect(r.returnPct).toBeNull();
  });

  it('handles a single-day range', () => {
    const prices = flat('2024-01-01', 3, 4);
    const r = simulateDca(
      input({ prices, frequency: 'daily', startDate: '2024-01-02', endDate: '2024-01-02' }),
    );
    expect(r.buys).toHaveLength(1);
    expect(r.unitsHeld).toBe(25);
  });
});

describe('simulateDca: validation', () => {
  const prices = flat('2024-01-01', 5, 1);

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])('rejects amountPerBuy %s', (amount) => {
    expect(() => simulateDca(input({ prices, amountPerBuy: amount }))).toThrow(RangeError);
  });

  it('rejects start after end', () => {
    expect(() =>
      simulateDca(input({ prices, startDate: '2024-02-01', endDate: '2024-01-01' })),
    ).toThrow(/startDate/);
  });

  it('rejects invalid dates', () => {
    expect(() => simulateDca(input({ prices, startDate: '2024-02-30' }))).toThrow(/startDate/);
    expect(() => simulateDca(input({ prices, endDate: 'tomorrow' }))).toThrow(/endDate/);
  });

  it('rejects an unknown frequency', () => {
    expect(() =>
      simulateDca(input({ prices, frequency: 'yearly' as unknown as DcaInput['frequency'] })),
    ).toThrow(/frequency/);
  });

  it.each([0, -1, Number.NaN])('rejects price %s', (price) => {
    expect(() => simulateDca(input({ prices: [{ date: '2024-01-01', price }] }))).toThrow(
      /positive/,
    );
  });

  it('rejects duplicate price dates', () => {
    expect(() =>
      simulateDca(
        input({
          prices: [
            { date: '2024-01-01', price: 1 },
            { date: '2024-01-01', price: 2 },
          ],
        }),
      ),
    ).toThrow(/Duplicate/);
  });

  it('rejects malformed price dates', () => {
    expect(() => simulateDca(input({ prices: [{ date: '2024/01/01', price: 1 }] }))).toThrow(
      /Invalid price date/,
    );
  });
});
