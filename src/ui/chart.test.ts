import { describe, expect, it } from 'vitest';
import { chartGeometry, nearestIndex, niceMax } from './chart';

const box = { width: 400, height: 200, top: 0, right: 0, bottom: 0, left: 0 };

describe('niceMax', () => {
  it.each([
    [0, 1],
    [7, 10],
    [101, 200],
    [230, 250],
    [4100, 5000],
    [1000, 1000],
  ])('%d → %d', (max, nice) => expect(niceMax(max)).toBe(nice));
});

describe('chartGeometry', () => {
  const series = [
    { date: '2026-01-01', invested: 100, value: 100 },
    { date: '2026-01-02', invested: 100, value: 150 },
    { date: '2026-01-03', invested: 200, value: 180 },
  ];

  it('spans the plot width and scales y to a nice max', () => {
    const g = chartGeometry(series, box);
    expect(g.yMax).toBe(200);
    expect(g.xs).toEqual([0, 200, 400]);
    expect(g.yValue).toEqual([100, 50, 20]);
    expect(g.yInvested).toEqual([100, 100, 0]);
  });

  it('draws invested as a step line and value as a polyline', () => {
    const g = chartGeometry(series, box);
    expect(g.valuePath).toBe('M0,100L200,50L400,20');
    expect(g.investedPath).toBe('M0,100H200V100H400V0');
  });

  it('puts y ticks from zero to the max and always labels the first and last date', () => {
    const g = chartGeometry(series, box, 4);
    expect(g.yTicks.map((t) => t.value)).toEqual([0, 50, 100, 150, 200]);
    expect(g.xTicks[0]).toBe(0);
    expect(g.xTicks[g.xTicks.length - 1]).toBe(2);
  });

  it('keeps x labels apart on long series', () => {
    const long = Array.from({ length: 365 }, (_, i) => ({ date: `d${i}`, invested: i, value: i }));
    const g = chartGeometry(long, { ...box, width: 800 });
    expect(g.xTicks.length).toBeLessThanOrEqual(9);
    expect(g.xTicks[g.xTicks.length - 1]).toBe(364);
  });

  it('centres a single point', () => {
    const g = chartGeometry([series[0]!], box);
    expect(g.xs).toEqual([200]);
  });
});

describe('nearestIndex', () => {
  it('picks the closest x', () => {
    expect(nearestIndex([0, 100, 200], 40)).toBe(0);
    expect(nearestIndex([0, 100, 200], 160)).toBe(2);
  });
});
