/**
 * Pakistani mobile numbers (§23: phone OTP first, +92).
 * Accepts 03XXXXXXXXX, 3XXXXXXXXX, 923XXXXXXXXX, +923XXXXXXXXX, with spaces/dashes.
 * Returns E.164 (+923XXXXXXXXX) or null.
 */
export function normalizePkPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  const m = /^(?:\+?92|0)?(3\d{9})$/.exec(digits);
  return m ? `+92${m[1]}` : null;
}

/** +923001234567 → 0300 1234567 */
export function formatPkPhone(e164: string): string {
  const m = /^\+92(3\d{2})(\d{7})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]}` : e164;
}
