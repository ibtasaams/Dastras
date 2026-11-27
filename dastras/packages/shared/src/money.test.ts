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

import { normalizePkPhone, formatPkPhone } from './phone';

describe('Pakistani phone numbers', () => {
  it.each([
    ['03001234567', '+923001234567'],
    ['0300 1234567', '+923001234567'],
    ['0300-123-4567', '+923001234567'],
    ['+923001234567', '+923001234567'],
    ['923001234567', '+923001234567'],
    ['3001234567', '+923001234567'],
  ])('%s → %s', (input, out) => expect(normalizePkPhone(input)).toBe(out));
  it.each(['0421234567', '+9230012345', '+4479460000000', 'abc'])('rejects %s', (input) =>
    expect(normalizePkPhone(input)).toBeNull(),
  );
  it('formats for display', () => expect(formatPkPhone('+923001234567')).toBe('0300 1234567'));
});

import { suggestCategory } from './suggest';
import type { CategoryNode } from './dto';

describe('S10 category suggestion', () => {
  const cat = (slug: string, keywords: string[]): CategoryNode => ({
    id: slug,
    slug,
    nameEn: slug,
    nameUr: slug,
    icon: null,
    budgetMin: 0,
    budgetMax: 0,
    keywords,
    children: [],
  });
  const cats = [
    cat('plumbing', ['tap', 'leak', 'leaking', 'nalka', 'pipe']),
    cat('electrician', ['fan', 'wiring', 'bijli']),
  ];
  it('matches English and Roman Urdu words', () => {
    expect(suggestCategory('Fix leaking kitchen tap', cats)?.slug).toBe('plumbing');
    expect(suggestCategory('nalka theek karna hai', cats)?.slug).toBe('plumbing');
    expect(suggestCategory('Ceiling fan installation', cats)?.slug).toBe('electrician');
  });
  it('returns null when nothing matches', () => {
    expect(suggestCategory('Help with my garden', cats)).toBeNull();
  });
});
