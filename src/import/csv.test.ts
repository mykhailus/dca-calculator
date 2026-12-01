import { describe, expect, it } from 'vitest';
import { simulateDca } from '../engine';
import { parsePriceCsv, PriceCsvError, readPriceCsvFile } from './csv';
import ambiguousDayMonth from './fixtures/ambiguous-day-month.csv?raw';
import badRows from './fixtures/bad-rows.csv?raw';
import btcUsd from './fixtures/btc-usd.csv?raw';
import coingeckoMs from './fixtures/coingecko-ms.csv?raw';
import europeanSemicolon from './fixtures/european-semicolon.csv?raw';
import namedMonths from './fixtures/named-months.csv?raw';
import noHeader from './fixtures/no-header.csv?raw';
import usThousands from './fixtures/us-thousands.csv?raw';
import yahooStyle from './fixtures/yahoo-style.csv?raw';

function expectError(text: string, message: RegExp, options?: Parameters<typeof parsePriceCsv>[1]) {
  expect(() => parsePriceCsv(text, options)).toThrow(PriceCsvError);
  expect(() => parsePriceCsv(text, options)).toThrow(message);
}

describe('parsePriceCsv with the project price file (btc-usd.csv)', () => {
  const result = parsePriceCsv(btcUsd);

  it('detects the event_date and close_price_usd columns', () => {
    expect(result.columns).toEqual({ date: 'event_date', price: 'close_price_usd' });
    expect(result.dateFormat).toBe('YYYY-MM-DD');
    expect(result.decimalMark).toBe('.');
  });

  it('reads 30 days of November 2026 and keeps full precision', () => {
    expect(result.rowCount).toBe(31);
    expect(result.prices).toHaveLength(30);
    expect(result.prices[0]).toEqual({ date: '2026-11-01', price: 78293.83909746421 });
    expect(result.prices.at(-1)).toEqual({ date: '2026-11-30', price: 59551.72759038619 });
  });

  it('skips the 2026-12-01 row whose close price is empty, with its line number', () => {
    expect(result.issues).toEqual([{ line: 32, message: 'close_price_usd is empty.' }]);
    expect(result.notes).toEqual([]);
  });

  it('feeds straight into simulateDca', () => {
    const dca = simulateDca({
      prices: result.prices,
      amountPerBuy: 100,
      frequency: 'weekly',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(dca.buys.map((b) => b.date)).toEqual([
      '2026-11-01',
      '2026-11-08',
      '2026-11-15',
      '2026-11-22',
      '2026-11-29',
    ]);
    expect(dca.totalInvested).toBe(500);
    expect(dca.valuationDate).toBe('2026-11-30');
  });
});

describe('parsePriceCsv column detection', () => {
  it('prefers Close over Adj Close and Open in a Yahoo-style file', () => {
    const r = parsePriceCsv(yahooStyle);
    expect(r.columns).toEqual({ date: 'Date', price: 'Close' });
    expect(r.prices[0]).toEqual({ date: '2024-01-02', price: 185.64 });
  });

  it('falls back to Adj Close when there is no plain close column', () => {
    const r = parsePriceCsv('Date,Open,Adj Close\n2024-01-02,1,2\n');
    expect(r.columns.price).toBe('Adj Close');
  });

  it('finds CoinGecko snapped_at/price and reads millisecond timestamps in UTC', () => {
    const r = parsePriceCsv(coingeckoMs);
    expect(r.columns).toEqual({ date: 'snapped_at', price: 'price' });
    expect(r.dateFormat).toBe('Unix timestamp (milliseconds)');
    expect(r.prices).toEqual([
      { date: '2026-11-01', price: 78293.84 },
      { date: '2026-11-02', price: 76709.41 },
    ]);
  });

  it('reads Unix seconds', () => {
    const r = parsePriceCsv('time,close\n1793491200,5\n');
    expect(r.prices).toEqual([{ date: '2026-11-01', price: 5 }]);
  });

  it('reads a file without a header row by content', () => {
    const r = parsePriceCsv(noHeader);
    expect(r.columns).toEqual({ date: 'column 1', price: 'column 2' });
    expect(r.prices).toHaveLength(2);
    expect(r.notes[0]).toMatch(/no header row/);
  });

  it('uses column content when headers are unhelpful', () => {
    const r = parsePriceCsv('when,amount,note\n2026-11-01,100,a\n2026-11-02,101,b\n');
    expect(r.columns).toEqual({ date: 'when', price: 'amount' });
    expect(r.notes).toHaveLength(2);
  });

  it('accepts explicit columns by name or index', () => {
    const r = parsePriceCsv(yahooStyle, { dateColumn: 'date', priceColumn: 'adj close' });
    expect(r.prices[0]!.price).toBe(184.94);
    const byIndex = parsePriceCsv(yahooStyle, { priceColumn: 1 });
    expect(byIndex.columns.price).toBe('Open');
  });

  it('rejects two equally good price columns', () => {
    expectError('date,close_usd,close_eur\n2026-11-01,1,2\n', /"close_usd", "close_eur".*priceColumn/);
  });

  it('rejects files where no price column can be chosen', () => {
    expectError('date,open,high\n2026-11-01,1,2\n', /several numeric columns.*priceColumn/);
    expectError('date,comment\n2026-11-01,hello\n', /no column with numbers/);
  });

  it('rejects a missing date column and unknown column options', () => {
    expectError('name,close\nfoo,1\n', /Couldn't find a date column/);
    expectError(yahooStyle, /no "Price" column/, { priceColumn: 'Price' });
    expectError(yahooStyle, /column number 9 doesn't exist/, { priceColumn: 9 });
  });
});

describe('parsePriceCsv date formats', () => {
  it('reads day-first dates with dots and a semicolon delimiter', () => {
    const r = parsePriceCsv(europeanSemicolon);
    expect(r.columns).toEqual({ date: 'Datum', price: 'Schlusskurs' });
    expect(r.dateFormat).toBe('DD/MM/YYYY');
    expect(r.decimalMark).toBe(',');
    expect(r.prices[0]).toEqual({ date: '2026-11-01', price: 78293.84 });
    // Days 01-03 never exceed 12 and both readings are sorted, so the dot convention decides.
    expect(r.notes[0]).toMatch(/read as day-first because dates written with dots/);
  });

  it('reads month-first dates, quoted, newest first', () => {
    const r = parsePriceCsv(usThousands);
    expect(r.columns).toEqual({ date: 'Date', price: 'Close/Last' });
    expect(r.dateFormat).toBe('MM/DD/YYYY');
    expect(r.prices.map((p) => p.date)).toEqual(['2026-11-12', '2026-11-13', '2026-11-14']);
  });

  it('settles day/month order from a day over 12', () => {
    expect(parsePriceCsv('date,close\n13/01/2026,1\n').prices[0]!.date).toBe('2026-01-13');
    expect(parsePriceCsv('date,close\n01/13/2026,1\n').prices[0]!.date).toBe('2026-01-13');
  });

  it('rejects a mix of day-first and month-first dates', () => {
    expectError('date,close\n13/01/2026,1\n01/13/2026,2\n', /mix day-first.*month-first/);
  });

  it('rejects order it cannot tell, and accepts an explicit dateOrder', () => {
    expectError('date,close\n01/02/2026,1\n', /Pass dateOrder/);
    expect(parsePriceCsv('date,close\n01/02/2026,1\n', { dateOrder: 'MDY' }).prices[0]!.date).toBe(
      '2026-01-02',
    );
  });

  it('uses row order when only one reading is sorted', () => {
    // Day-first: Jan 11, Jan 12, Feb 1, Feb 2. Month-first: Nov 1, Dec 1, Jan 2, Feb 2: not sorted.
    const r = parsePriceCsv('date,close\n11/01/2026,1\n12/01/2026,2\n01/02/2026,3\n02/02/2026,4\n');
    expect(r.notes[0]).toMatch(/read as day-first because that keeps the rows in date order/);
    expect(r.prices.map((p) => p.date)).toEqual(['2026-01-11', '2026-01-12', '2026-02-01', '2026-02-02']);
  });

  it('refuses to guess when both readings are sorted (01/11..04/11)', () => {
    // Day-first: Nov 1-4. Month-first: Jan 11, Feb 11, Mar 11, Apr 11. Both sorted.
    expectError(ambiguousDayMonth, /Pass dateOrder/);
    expect(parsePriceCsv(ambiguousDayMonth, { dateOrder: 'DMY' }).prices[3]!.date).toBe('2026-11-04');
  });

  it('reads month names and ignores times and time zones', () => {
    const r = parsePriceCsv(namedMonths);
    expect(r.columns).toEqual({ date: 'Day', price: 'Price' });
    expect(r.prices.map((p) => p.date)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04']);
    const times = parsePriceCsv(
      'date,close\n2026-11-01T23:30:00-05:00,1\n2026/11/02 00:00:00 UTC,2\n2026.11.03,3\n',
    );
    expect(times.prices.map((p) => p.date)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
  });
});

describe('parsePriceCsv number formats', () => {
  it('reads $ and thousands separators', () => {
    expect(parsePriceCsv(usThousands).prices.at(-1)!.price).toBe(77384.59);
  });

  it('reads space and apostrophe thousands separators', () => {
    const r = parsePriceCsv('date;close\n2026-11-01;1 234,5\n2026-11-02;"1\u00a0235,25"\n');
    expect(r.prices.map((p) => p.price)).toEqual([1234.5, 1235.25]);
    expect(parsePriceCsv("date,close\n2026-11-01,1'234.5\n").prices[0]!.price).toBe(1234.5);
  });

  it('treats a lone "1,234" as one thousand two hundred thirty-four and says so', () => {
    const r = parsePriceCsv('date,close\n2026-11-01,"1,234"\n');
    expect(r.prices[0]!.price).toBe(1234);
    expect(r.notes[0]).toMatch(/thousands separator/);
  });

  it('lets one clear value settle "," as the decimal mark for the whole column', () => {
    const r = parsePriceCsv('date;close\n2026-11-01;1,234\n2026-11-02;1,5\n');
    expect(r.prices.map((p) => p.price)).toEqual([1.234, 1.5]);
  });

  it('rejects a column that mixes decimal marks', () => {
    expectError('date;close\n2026-11-01;1,234.5\n2026-11-02;1.234,5\n', /mix "\." and ","/);
  });

  it('reads scientific notation', () => {
    expect(parsePriceCsv('date,close\n2026-11-01,1.5e3\n').prices[0]!.price).toBe(1500);
  });
});

describe('parsePriceCsv bad rows', () => {
  const r = parsePriceCsv(badRows);

  it('keeps the good rows', () => {
    expect(r.prices).toEqual([
      { date: '2026-11-01', price: 100 },
      { date: '2026-11-06', price: 106 },
      { date: '2026-11-08', price: 108 },
    ]);
    expect(r.rowCount).toBe(11);
  });

  it('lists every skipped row with its file line and reason', () => {
    expect(r.issues).toEqual([
      { line: 4, message: 'close is empty.' },
      { line: 5, message: 'Can\'t read "not a date" as a date.' },
      { line: 6, message: 'Can\'t read "2026-02-30" as a date.' },
      { line: 7, message: 'Can\'t read "abc" as a price.' },
      { line: 8, message: 'Price "-5" must be greater than zero.' },
      { line: 9, message: 'Price "0" must be greater than zero.' },
      { line: 11, message: '2026-11-06 already appears on line 10; this row was skipped.' },
      { line: 12, message: 'close is empty.' },
    ]);
  });

  it('rejects files with nothing usable', () => {
    expectError('', /empty/);
    expectError('\n\n', /empty/);
    expectError('date,close\n', /no data rows/);
    expectError('date,close\n2026-11-01,\n2026-11-02,x\n', /No usable prices.*line 2: close is empty/);
  });

  it('rejects an unclosed quote', () => {
    expectError('date,close\n2026-11-01,"100\n2026-11-02,101\n', /never closed/);
  });

  it('strips a UTF-8 byte order mark', () => {
    expect(parsePriceCsv('\uFEFFDate,Close\n2026-11-01,1\n').columns.date).toBe('Date');
  });
});

describe('readPriceCsvFile', () => {
  it('reads a Blob', async () => {
    const r = await readPriceCsvFile(new Blob([btcUsd], { type: 'text/csv' }));
    expect(r.prices).toHaveLength(30);
  });
});
