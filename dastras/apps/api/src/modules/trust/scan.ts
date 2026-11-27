/**
 * §19.8 contact-detail moderation. Finds Pakistani mobiles (incl. Urdu digits and spelled-out
 * digits in English / Roman Urdu), emails and links/social handles, and masks them with [hidden].
 *
 * Design: we never rewrite the whole text. We find *spans* in the original string and replace
 * only those, so the rest of the message stays exactly as typed.
 */

export type ScanRule = 'pk_mobile' | 'email' | 'link';

export interface ScanResult {
  /** Text with every hit replaced by [hidden]. Equal to `original` when nothing was found. */
  masked: string;
  original: string;
  hits: ScanRule[];
  changed: boolean;
}

export const HIDDEN = '[hidden]';

// ───────────── digits and number words ─────────────

const URDU_DIGITS: Record<string, string> = {};
for (let i = 0; i < 10; i++) {
  URDU_DIGITS[String.fromCharCode(0x06f0 + i)] = String(i); // Extended Arabic-Indic (Urdu)
  URDU_DIGITS[String.fromCharCode(0x0660 + i)] = String(i); // Arabic-Indic
}

/** English + Roman Urdu number words. Only used inside runs of numbers (see findNumberRuns). */
const NUMBER_WORDS: Record<string, string> = {
  zero: '0',
  sifr: '0',
  sifar: '0',
  one: '1',
  ek: '1',
  aik: '1',
  two: '2',
  do: '2',
  doo: '2',
  three: '3',
  teen: '3',
  tin: '3',
  four: '4',
  char: '4',
  chaar: '4',
  chār: '4',
  five: '5',
  panch: '5',
  paanch: '5',
  panj: '5',
  six: '6',
  chay: '6',
  chhe: '6',
  chhay: '6',
  che: '6',
  chey: '6',
  seven: '7',
  saat: '7',
  sat: '7',
  eight: '8',
  aath: '8',
  ath: '8',
  aat: '8',
  nine: '9',
  nau: '9',
  no: '9',
  nao: '9',
};

/** Replace Urdu / Eastern-Arabic digits with ASCII (same length, so spans stay aligned). */
export function asciiDigits(text: string): string {
  return text.replace(/[۰-۹٠-٩]/g, (d) => URDU_DIGITS[d] ?? d);
}

interface Span {
  start: number;
  end: number;
  rule: ScanRule;
}

/**
 * Tokens that are digit groups or number words, separated only by spaces, dots, dashes,
 * slashes, brackets or a leading '+'. Words alone ("do", "no") never count: a run must contain
 * at least 7 digits before we look at it, so "I can do it" or "no problem" are safe.
 */
const TOKEN = /\+?\d+|[a-zāA-Z]+/g;
const SEPARATOR = /^[\s.\-–—()/,_]*$/;

function findNumberRuns(text: string): { start: number; end: number; digits: string }[] {
  const runs: { start: number; end: number; digits: string }[] = [];
  let cur: { start: number; end: number; digits: string } | null = null;
  for (const m of text.matchAll(TOKEN)) {
    const tok = m[0];
    const at = m.index;
    const word = tok.toLowerCase();
    const value = /^\+?\d+$/.test(tok) ? tok.replace('+', '') : NUMBER_WORDS[word];
    const gapOk = cur !== null && SEPARATOR.test(text.slice(cur.end, at));
    if (value === undefined) {
      if (cur) runs.push(cur);
      cur = null;
      continue;
    }
    if (cur && gapOk) {
      cur.end = at + tok.length;
      cur.digits += value;
    } else {
      if (cur) runs.push(cur);
      cur = { start: at, end: at + tok.length, digits: value };
    }
  }
  if (cur) runs.push(cur);
  return runs.filter((r) => r.digits.length >= 7);
}

/** A run is a mobile number if its digits are exactly [92|0]3XXXXXXXXX (10–12 digits). */
const PK_MOBILE_DIGITS = /^(?:92|0)?3\d{9}$/;
/** …or contains one, e.g. "call 03001234567 now" glued to other numbers like "0300123456789". */
const PK_MOBILE_INSIDE = /(?:92|0)3\d{9}/;

// ───────────── emails, links, handles ─────────────

const EMAIL =
  /[\w.+-]+\s*(?:@|\(at\)|\[at\]|\s+at\s+)\s*[\w-]+(?:(?:\.|\s*\(dot\)\s*|\s*\[dot\]\s*|\s+dot\s+)[a-z]{2,})+/gi;
const PLAIN_EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const URL_LIKE =
  /\b(?:https?:\/\/\S+|www\.\S+|wa\.me\/?\S*|(?:fb|facebook|instagram|insta|t)\.(?:com|me)\/?\S*|[a-z0-9-]+\.(?:com|pk|net|org|io|me|co)(?:\.[a-z]{2})?(?:\/\S*)?)/gi;
const APP_WORDS =
  /\b(?:whats\s?app|watsapp|wtsp|insta(?:gram)?|facebook|fb|telegram|snapchat|snap|imo|signal)\b/gi;
const HANDLE = /(^|[\s:(])@[a-z0-9_.]{3,}/gi;

function collect(re: RegExp, text: string, rule: ScanRule, spans: Span[], adjust = 0): void {
  for (const m of text.matchAll(re)) {
    const lead = adjust && m[1] ? m[1].length : 0;
    spans.push({ start: m.index + lead, end: m.index + m[0].length, rule });
  }
}

/** Find every contact-detail span (merged when they overlap) and the rules that fired. */
export function findContactSpans(text: string): { spans: Span[]; rules: ScanRule[] } {
  const t = asciiDigits(text);
  const spans: Span[] = [];

  for (const run of findNumberRuns(t)) {
    if (PK_MOBILE_DIGITS.test(run.digits) || PK_MOBILE_INSIDE.test(run.digits)) {
      spans.push({ start: run.start, end: run.end, rule: 'pk_mobile' });
    }
  }
  collect(PLAIN_EMAIL, t, 'email', spans);
  collect(EMAIL, t, 'email', spans);
  collect(URL_LIKE, t, 'link', spans);
  collect(APP_WORDS, t, 'link', spans);
  collect(HANDLE, t, 'link', spans, 1);

  // "site.com" inside "me@site.com" is part of the email, not a separate link.
  const emails = spans.filter((s) => s.rule === 'email');
  const kept = spans.filter(
    (s) => s.rule !== 'link' || !emails.some((e) => s.start >= e.start && s.end <= e.end),
  );
  spans.length = 0;
  spans.push(...kept);

  const rules = [...new Set(spans.map((s) => s.rule))];
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Span[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  return { spans: merged, rules };
}

/** §19.8 scan + mask. */
export function scan(text: string): ScanResult {
  const { spans, rules: hits } = findContactSpans(text);
  if (!spans.length) return { masked: text, original: text, hits: [], changed: false };
  let out = '';
  let pos = 0;
  for (const s of spans) {
    out += text.slice(pos, s.start) + HIDDEN;
    pos = s.end;
  }
  out += text.slice(pos);
  return { masked: out, original: text, hits, changed: true };
}
