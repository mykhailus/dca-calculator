import { chartGeometry, nearestIndex, type ChartBox } from './chart';
import { formatCompact, formatMoney } from './format';
import type { SeriesPoint } from './series';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Short date for the x axis: `2026-11-04` → `Nov 4` (adds the year when the range spans years). */
function axisDate(iso: string, withYear: boolean): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!));
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: withYear ? undefined : 'numeric',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
}

/** Draws the value-vs-invested line chart into `container`, replacing what was there. */
export function renderChart(container: HTMLElement, series: readonly SeriesPoint[]): void {
  container.replaceChildren();
  if (series.length === 0) return;

  const width = Math.max(300, Math.round(container.clientWidth || 800));
  const height = width < 500 ? 240 : 320;
  const box: ChartBox = { width, height, top: 12, right: 12, bottom: 28, left: 52 };
  const g = chartGeometry(series, box);
  const spansYears = series[0]!.date.slice(0, 4) !== series[series.length - 1]!.date.slice(0, 4) && series.length > 400;

  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img' });
  svg.setAttribute(
    'aria-label',
    `Line chart. Portfolio value ends at ${formatMoney(series[series.length - 1]!.value)} against ${formatMoney(
      series[series.length - 1]!.invested,
    )} invested. The table below lists every buy.`,
  );

  for (const t of g.yTicks) {
    svg.append(el('line', { class: t.value === 0 ? 'baseline' : 'grid', x1: box.left, x2: width - box.right, y1: t.y, y2: t.y }));
    const label = el('text', { x: box.left - 8, y: t.y + 4, 'text-anchor': 'end' });
    label.textContent = formatCompact(t.value);
    svg.append(label);
  }
  g.xTicks.forEach((i, k) => {
    const anchor = k === 0 ? 'start' : i === series.length - 1 ? 'end' : 'middle';
    const label = el('text', { x: g.xs[i]!, y: height - 8, 'text-anchor': anchor });
    label.textContent = axisDate(series[i]!.date, spansYears);
    svg.append(label);
  });

  svg.append(el('path', { class: 'line line-invested', d: g.investedPath }));
  svg.append(el('path', { class: 'line line-value', d: g.valuePath }));

  const cross = el('line', { class: 'crosshair', y1: box.top, y2: height - box.bottom, visibility: 'hidden' });
  const dotInvested = el('circle', { class: 'dot dot-invested', r: 4, visibility: 'hidden' });
  const dotValue = el('circle', { class: 'dot dot-value', r: 4, visibility: 'hidden' });
  const hit = el('rect', { x: box.left, y: 0, width: width - box.left - box.right, height, fill: 'transparent' });
  svg.append(cross, dotInvested, dotValue, hit);
  container.append(svg);

  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;
  container.append(tip);

  const show = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    const scale = width / rect.width;
    const i = nearestIndex(g.xs, (clientX - rect.left) * scale);
    const p = series[i]!;
    const x = g.xs[i]!;
    for (const node of [cross, dotInvested, dotValue]) node.setAttribute('visibility', 'visible');
    cross.setAttribute('x1', String(x));
    cross.setAttribute('x2', String(x));
    dotValue.setAttribute('cx', String(x));
    dotValue.setAttribute('cy', String(g.yValue[i]));
    dotInvested.setAttribute('cx', String(x));
    dotInvested.setAttribute('cy', String(g.yInvested[i]));

    tip.innerHTML = '';
    const head = document.createElement('div');
    head.className = 't-date';
    head.textContent = p.date;
    tip.append(head);
    for (const [cls, name, v] of [
      ['swatch-value', 'Value', p.value],
      ['swatch-invested', 'Invested', p.invested],
    ] as const) {
      const row = document.createElement('div');
      row.className = 't-row';
      const sw = document.createElement('i');
      sw.className = `swatch ${cls}`;
      row.append(sw, `${name}: ${formatMoney(v)}`);
      tip.append(row);
    }
    tip.hidden = false;
    const px = x / scale;
    const tipW = tip.offsetWidth;
    const left = px + 12 + tipW > rect.width ? px - 12 - tipW : px + 12;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${Math.min(g.yValue[i]!, g.yInvested[i]!) / scale - 8}px`;
  };
  const hide = () => {
    for (const node of [cross, dotInvested, dotValue]) node.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  };
  hit.addEventListener('pointermove', (e) => show(e.clientX));
  hit.addEventListener('pointerdown', (e) => show(e.clientX));
  hit.addEventListener('pointerleave', hide);
}
