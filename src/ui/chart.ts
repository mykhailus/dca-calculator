import type { SeriesPoint } from './series';

export interface ChartBox {
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ChartGeometry {
  /** Polyline for portfolio value. */
  valuePath: string;
  /** Step line for amount invested: it only changes on buy days. */
  investedPath: string;
  xs: number[];
  yValue: number[];
  yInvested: number[];
  yTicks: { y: number; value: number }[];
  /** Indexes into the series to label on the x axis. */
  xTicks: number[];
  yMax: number;
}

/** Rounds up to 1, 2, 2.5 or 5 × 10^k so the axis gets even ticks. */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const exp = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * exp >= max) return step * exp;
  }
  return 10 * exp;
}

/** Pure layout: turns the series into SVG coordinates inside `box`. */
export function chartGeometry(series: readonly SeriesPoint[], box: ChartBox, tickCount = 4): ChartGeometry {
  const plotW = box.width - box.left - box.right;
  const plotH = box.height - box.top - box.bottom;
  const n = series.length;
  const yMax = niceMax(Math.max(0, ...series.map((p) => Math.max(p.value, p.invested))));

  const xs = series.map((_, i) => box.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW));
  const yOf = (v: number) => box.top + plotH - (v / yMax) * plotH;
  const yValue = series.map((p) => yOf(p.value));
  const yInvested = series.map((p) => yOf(p.invested));

  const r = (v: number) => Math.round(v * 10) / 10;
  const valuePath = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${r(x)},${r(yValue[i]!)}`).join('');
  let investedPath = '';
  xs.forEach((x, i) => {
    if (i === 0) investedPath += `M${r(x)},${r(yInvested[0]!)}`;
    else investedPath += `H${r(x)}V${r(yInvested[i]!)}`;
  });

  const yTicks = Array.from({ length: tickCount + 1 }, (_, k) => {
    const value = (yMax * k) / tickCount;
    return { y: yOf(value), value };
  });

  const maxLabels = Math.max(2, Math.floor(plotW / 90));
  const xTicks: number[] = [];
  if (n > 0) {
    const step = Math.max(1, Math.ceil((n - 1) / (maxLabels - 1)));
    for (let i = 0; i < n; i += step) xTicks.push(i);
    if (xTicks[xTicks.length - 1] !== n - 1) {
      // Keep the last date; drop the previous label if it would collide.
      if (xTicks.length > 1 && n - 1 - xTicks[xTicks.length - 1]! < step / 2) xTicks.pop();
      xTicks.push(n - 1);
    }
  }

  return { valuePath, investedPath, xs, yValue, yInvested, yTicks, xTicks, yMax };
}

/** Index of the series point nearest to pixel `x`. */
export function nearestIndex(xs: readonly number[], x: number): number {
  let best = 0;
  for (let i = 1; i < xs.length; i++) {
    if (Math.abs(xs[i]! - x) < Math.abs(xs[best]! - x)) best = i;
  }
  return best;
}
