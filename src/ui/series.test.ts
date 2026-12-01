import { describe, expect, it } from 'vitest';
import { simulateDca, type PricePoint } from '../engine';
import { buildValueSeries } from './series';

const prices: PricePoint[] = [
  { date: '2026-01-01', price: 10 },
  { date: '2026-01-02', price: 20 },
  { date: '2026-01-05', price: 40 },
  { date: '2026-01-08', price: 20 },
];

describe('buildValueSeries', () => {
  it('has one point per trading date in range and steps invested on buy days', () => {
    const result = simulateDca({ prices, amountPerBuy: 100, frequency: 'weekly', startDate: '2026-01-01', endDate: '2026-01-08' });
    const series = buildValueSeries(prices, result, '2026-01-01', '2026-01-08');
    expect(series.map((p) => p.date)).toEqual(['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-08']);
    expect(series.map((p) => p.invested)).toEqual([100, 100, 100, 200]);
    // 10 units after the first buy, 15 after the second.
    expect(series.map((p) => p.value)).toEqual([100, 200, 400, 300]);
  });

  it('ends at the engine totals', () => {
    const result = simulateDca({ prices, amountPerBuy: 50, frequency: 'daily', startDate: '2026-01-02', endDate: '2026-01-08' });
    const series = buildValueSeries(prices, result, '2026-01-02', '2026-01-08');
    const last = series[series.length - 1]!;
    expect(last.invested).toBe(result.totalInvested);
    expect(last.value).toBeCloseTo(result.finalValue, 10);
  });

  it('counts a buy rolled forward to the next trading day on that day', () => {
    // Scheduled 2026-01-03 (no price) → bought 2026-01-05.
    const result = simulateDca({ prices, amountPerBuy: 100, frequency: 'monthly', startDate: '2026-01-03', endDate: '2026-01-08' });
    const series = buildValueSeries(prices, result, '2026-01-03', '2026-01-08');
    expect(series).toEqual([
      { date: '2026-01-05', invested: 100, value: 100 },
      { date: '2026-01-08', invested: 100, value: 50 },
    ]);
  });

  it('is empty when no prices fall in range', () => {
    const result = simulateDca({ prices, amountPerBuy: 100, frequency: 'daily', startDate: '2026-02-01', endDate: '2026-02-05' });
    expect(buildValueSeries(prices, result, '2026-02-01', '2026-02-05')).toEqual([]);
  });
});
