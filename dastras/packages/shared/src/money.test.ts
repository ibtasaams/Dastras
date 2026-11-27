import { describe, expect, it } from 'vitest';
import { formatRs, percentOf, rupees, assertPaisa, formatBps } from './money';

describe('money helpers', () => {
  it('converts whole rupees to paisa', () => {
    expect(rupees(2500)).toBe(250_000);
    expect(() => rupees(2.5)).toThrow();
  });
  it('formats rupees', () => {
    expect(formatRs(264_900)).toBe('Rs 2,649');
    expect(formatRs(264_950)).toBe('Rs 2,649.50');
    expect(formatRs(0, { alwaysDecimals: true })).toBe('Rs 0.00');
    expect(formatRs(-14_900)).toBe('−Rs 149');
  });
  it('takes a percentage in integer paisa', () => {
    expect(percentOf(250_000, 1000)).toBe(25_000); // 10% of Rs 2,500 = Rs 250
    expect(percentOf(333, 1000)).toBe(33);
    expect(percentOf(335, 1000)).toBe(34); // half-up
  });
  it('rejects fractional paisa', () => {
    expect(() => assertPaisa(1.5)).toThrow();
    expect(() => formatRs(0.1)).toThrow();
  });
  it('formats basis points', () => {
    expect(formatBps(1000)).toBe('10%');
    expect(formatBps(950)).toBe('9.5%');
  });
});
