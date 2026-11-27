/**
 * Money helpers (CLAUDE.md rule 1). Amounts are integer paisa (Rs 1 = 100 paisa).
 * In TypeScript they travel as safe integers; every helper asserts that, so a fractional
 * value can never sneak in. Percentages are basis points (1000 bps = 10%).
 */
export type Paisa = number;

export const PAISA_PER_RUPEE = 100;

export function assertPaisa(value: number, label = 'amount'): Paisa {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be an integer number of paisa, got ${value}`);
  }
  return value;
}

/** Whole rupees → paisa. Offers and price increases are whole rupees. */
export function rupees(wholeRupees: number): Paisa {
  if (!Number.isSafeInteger(wholeRupees)) {
    throw new TypeError(`Rupee amounts must be whole numbers, got ${wholeRupees}`);
  }
  return wholeRupees * PAISA_PER_RUPEE;
}

/** Integer percentage of an amount, rounded half-up to the nearest paisa. */
export function percentOf(amount: Paisa, bps: number): Paisa {
  assertPaisa(amount);
  if (!Number.isSafeInteger(bps) || bps < 0)
    throw new TypeError(`bps must be a non-negative integer`);
  const num = BigInt(amount) * BigInt(bps);
  const q = (num + 5000n) / 10000n; // half-up for non-negative amounts
  return Number(q);
}

/** Format paisa for display: "Rs 2,649" or "Rs 2,649.50". */
export function formatRs(amount: Paisa, opts: { alwaysDecimals?: boolean } = {}): string {
  assertPaisa(amount);
  const negative = amount < 0;
  const abs = Math.abs(amount);
  const whole = Math.floor(abs / PAISA_PER_RUPEE);
  const paisa = abs % PAISA_PER_RUPEE;
  const wholeStr = whole.toLocaleString('en-US');
  const showDecimals = opts.alwaysDecimals || paisa !== 0;
  const body = showDecimals ? `${wholeStr}.${String(paisa).padStart(2, '0')}` : wholeStr;
  return `${negative ? '−' : ''}Rs ${body}`;
}

/** Basis points → "10%" / "9.5%". */
export function formatBps(bps: number): string {
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}
