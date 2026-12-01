import { describe, expect, it } from 'vitest';
import type { PricePoint } from '../engine';
import { checkForm } from './form';

const prices: PricePoint[] = [
  { date: '2026-11-01', price: 1 },
  { date: '2026-11-30', price: 2 },
];
const ok = { amount: '100', frequency: 'weekly', startDate: '2026-11-01', endDate: '2026-11-30' };

describe('checkForm', () => {
  it('turns valid fields into engine input', () => {
    const check = checkForm(ok, prices);
    expect(check).toEqual({
      ok: true,
      input: { prices, amountPerBuy: 100, frequency: 'weekly', startDate: '2026-11-01', endDate: '2026-11-30' },
    });
  });

  it.each(['', '0', '-5', 'abc'])('rejects amount %j', (amount) => {
    const check = checkForm({ ...ok, amount }, prices);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.errors.amount).toBeDefined();
  });

  it('accepts decimal amounts', () => {
    const check = checkForm({ ...ok, amount: '12.5' }, prices);
    expect(check.ok && check.input.amountPerBuy).toBe(12.5);
  });

  it('rejects an unknown frequency', () => {
    const check = checkForm({ ...ok, frequency: 'yearly' }, prices);
    expect(!check.ok && check.errors.frequency).toBeTruthy();
  });

  it('rejects missing dates and an end before the start', () => {
    const missing = checkForm({ ...ok, startDate: '', endDate: '' }, prices);
    expect(!missing.ok && missing.errors.startDate && missing.errors.endDate).toBeTruthy();
    const reversed = checkForm({ ...ok, startDate: '2026-11-20', endDate: '2026-11-10' }, prices);
    expect(!reversed.ok && reversed.errors.endDate).toMatch(/on or after/);
  });

  it('rejects a range with no overlap with the file', () => {
    const check = checkForm({ ...ok, startDate: '2026-12-01', endDate: '2026-12-31' }, prices);
    expect(!check.ok && check.errors.startDate).toBe('The file only has prices from 2026-11-01 to 2026-11-30.');
  });

  it('allows a range that partly overlaps the file', () => {
    expect(checkForm({ ...ok, startDate: '2026-10-15', endDate: '2026-11-15' }, prices).ok).toBe(true);
  });
});
