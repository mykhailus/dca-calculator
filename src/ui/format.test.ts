import { describe, expect, it } from 'vitest';
import { formatMoney, formatPct, formatSignedMoney } from './format';

describe('format', () => {
  it('formats money with two decimals and separators', () => {
    expect(formatMoney(1234.5)).toBe('1,234.50');
    expect(formatSignedMoney(12)).toBe('+12.00');
    expect(formatSignedMoney(-12)).toBe('−12.00');
  });

  it('formats a fraction as a signed percent', () => {
    expect(formatPct(0.1234)).toBe('+12.34%');
    expect(formatPct(-0.05)).toBe('−5.00%');
    expect(formatPct(0)).toBe('0.00%');
    expect(formatPct(null)).toBe('n/a');
  });
});
