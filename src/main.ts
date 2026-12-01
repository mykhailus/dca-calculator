import './style.css';
import { simulateDca, type PricePoint } from './engine';
import { PriceCsvError, readPriceCsvFile } from './import';
import { checkForm, type RawForm } from './ui/form';
import { formatMoney, formatPct, formatPrice, formatSignedMoney, formatUnits } from './ui/format';
import { renderChart } from './ui/render-chart';
import { buildValueSeries, type SeriesPoint } from './ui/series';

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

const form = byId<HTMLFormElement>('dca-form');
const fileInput = byId<HTMLInputElement>('csv');
const fileStatus = byId<HTMLParagraphElement>('file-status');
const fileNotes = byId<HTMLUListElement>('file-notes');
const plan = byId<HTMLFieldSetElement>('plan');
const amount = byId<HTMLInputElement>('amount');
const frequency = byId<HTMLSelectElement>('frequency');
const startDate = byId<HTMLInputElement>('startDate');
const endDate = byId<HTMLInputElement>('endDate');
const results = byId<HTMLElement>('results');
const summary = byId<HTMLDListElement>('summary');
const summaryNote = byId<HTMLParagraphElement>('summary-note');
const chart = byId<HTMLDivElement>('chart');
const buysSummary = byId<HTMLElement>('buys-summary');
const buysBody = byId<HTMLTableSectionElement>('buys-body');

let prices: PricePoint[] = [];
let lastSeries: SeriesPoint[] = [];

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  fileStatus.classList.remove('is-error');
  fileStatus.textContent = `Reading ${file.name}…`;
  fileNotes.hidden = true;
  fileNotes.replaceChildren();
  try {
    const parsed = await readPriceCsvFile(file);
    prices = parsed.prices;
    const first = prices[0]!.date;
    const last = prices[prices.length - 1]!.date;
    fileStatus.textContent =
      `${prices.length} prices from ${first} to ${last}, using “${parsed.columns.date}” and “${parsed.columns.price}”.` +
      (parsed.issues.length ? ` Skipped ${parsed.issues.length} of ${parsed.rowCount} rows.` : '');
    const lines = [
      ...parsed.notes,
      ...parsed.issues.slice(0, 5).map((i) => `Line ${i.line}: ${i.message}`),
      ...(parsed.issues.length > 5 ? [`…and ${parsed.issues.length - 5} more skipped rows.`] : []),
    ];
    for (const text of lines) {
      const li = document.createElement('li');
      li.textContent = text;
      fileNotes.append(li);
    }
    fileNotes.hidden = lines.length === 0;

    for (const input of [startDate, endDate]) {
      input.min = first;
      input.max = last;
    }
    startDate.value = first;
    endDate.value = last;
    plan.disabled = false;
    update();
  } catch (err) {
    prices = [];
    plan.disabled = true;
    results.hidden = true;
    fileStatus.classList.add('is-error');
    fileStatus.textContent =
      err instanceof PriceCsvError ? `Couldn't read ${file.name}: ${err.message}` : `Couldn't read ${file.name}.`;
    if (!(err instanceof PriceCsvError)) console.error(err);
  }
});

form.addEventListener('input', (e) => {
  if (e.target !== fileInput) update();
});
form.addEventListener('submit', (e) => e.preventDefault());

function showErrors(errors: Partial<Record<keyof RawForm, string>>) {
  for (const key of ['amount', 'frequency', 'startDate', 'endDate'] as const) {
    const msg = errors[key] ?? '';
    const slot = form.querySelector<HTMLElement>(`[data-error-for="${key}"]`);
    if (slot) slot.textContent = msg;
    const input = byId<HTMLElement>(key);
    if (msg) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
}

function update() {
  if (prices.length === 0) return;
  const check = checkForm(
    { amount: amount.value, frequency: frequency.value, startDate: startDate.value, endDate: endDate.value },
    prices,
  );
  showErrors(check.ok ? {} : check.errors);
  if (!check.ok) {
    results.hidden = true;
    return;
  }

  const result = simulateDca(check.input);
  results.hidden = false;

  const stat = (label: string, value: string, sub?: string, cls?: string) => {
    const box = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    if (cls) dd.classList.add(cls);
    if (sub) {
      const s = document.createElement('span');
      s.className = 'sub';
      s.textContent = sub;
      dd.append(s);
    }
    box.append(dt, dd);
    return box;
  };
  const trend = result.returnAmount > 0 ? 'up' : result.returnAmount < 0 ? 'down' : undefined;
  summary.replaceChildren(
    stat('Total invested', formatMoney(result.totalInvested), `${result.buys.length} buys`),
    stat(
      'Portfolio value',
      formatMoney(result.finalValue),
      result.valuationDate ? `at ${formatPrice(result.valuationPrice!)} on ${result.valuationDate}` : undefined,
    ),
    stat('Return', formatPct(result.returnPct), formatSignedMoney(result.returnAmount), trend),
    stat(
      'Average cost',
      result.averageCost === null ? 'n/a' : formatPrice(result.averageCost),
      `${formatUnits(result.unitsHeld)} units held`,
    ),
  );
  summaryNote.textContent =
    result.buys.length === 0
      ? 'No buys fall inside this date range. Widen the range or pick a more frequent schedule.'
      : 'A buy scheduled on a day with no price uses the next trading day’s price. Holdings are valued at the last price on or before the end date.';

  lastSeries = buildValueSeries(prices, result, check.input.startDate, check.input.endDate);
  renderChart(chart, lastSeries);

  buysSummary.textContent = `Every buy (${result.buys.length})`;
  buysBody.replaceChildren(
    ...result.buys.map((b) => {
      const tr = document.createElement('tr');
      for (const text of [b.date, formatPrice(b.price), formatMoney(b.amount), formatUnits(b.units)]) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.append(td);
      }
      return tr;
    }),
  );
}

let resizeTimer: number | undefined;
new ResizeObserver(() => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    if (!results.hidden && lastSeries.length) renderChart(chart, lastSeries);
  }, 100);
}).observe(chart);
