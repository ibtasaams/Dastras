/**
 * Voice-to-Task parser: turns what someone says (English, Roman Urdu or Urdu script) into a
 * task draft. Pure rules, no AI service: the words are matched against our categories, areas,
 * day words and rupee amounts. Everything it fills stays editable in the wizard.
 */
import { AREAS, type Area } from './areas';
import type { CategoryNode } from './dto';
import { suggestCategory } from './suggest';

export interface SpokenTask {
  title: string;
  details: string;
  categoryId: string | null;
  area: Area | null;
  dueDate: string | null; // YYYY-MM-DD
  timeOfDay: 'morning' | 'midday' | 'afternoon' | 'evening' | null;
  budget: number | null; // whole rupees
  isOnline: boolean;
}

const URDU_DIGITS: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

const DAY_WORDS: [RegExp, number][] = [
  [/\b(today|aaj|aj)\b|آج/i, 0],
  [/\b(tomorrow|kal)\b|کل/i, 1],
  [/\b(day after tomorrow|parson|parso)\b|پرسوں/i, 2],
];

const TIME_WORDS: [RegExp, SpokenTask['timeOfDay']][] = [
  [/\b(morning|subah|subha|savere)\b|صبح/i, 'morning'],
  [/\b(noon|midday|dopahar|dopehar)\b|دوپہر/i, 'midday'],
  [/\b(afternoon|sehpahar|asar)\b|سہ پہر/i, 'afternoon'],
  [/\b(evening|night|shaam|sham|raat)\b|شام|رات/i, 'evening'],
];

// "2000", "2,000", "2k", "2 hazar", "2000 rupay", "do hazar" (2–9 thousand in words)
const HAZAR_WORDS: Record<string, number> = {
  ek: 1,
  aik: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  panch: 5,
  paanch: 5,
  chay: 6,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  dus: 10,
  bees: 20,
};

function parseBudget(t: string): number | null {
  const k = t.match(/(\d+(?:\.\d+)?)\s*k\b/i);
  if (k) return Math.round(Number(k[1]) * 1000);
  const hazarNum = t.match(/(\d+)\s*(hazar|hazaar|thousand|ہزار)/i);
  if (hazarNum) return Number(hazarNum[1]) * 1000;
  const hazarWord = t.match(/\b([a-z]+)\s+(hazar|hazaar|thousand)\b/i);
  if (hazarWord && HAZAR_WORDS[hazarWord[1]!.toLowerCase()])
    return HAZAR_WORDS[hazarWord[1]!.toLowerCase()]! * 1000;
  // A plain number near a money word, or any 3–6 digit number that isn't a phone or a sector.
  const money = t.match(
    /(?:rs\.?|rupees?|rupay|rupaye|روپے)\s*([\d,]{3,7})|([\d,]{3,7})\s*(?:rs|rupees?|rupay|rupaye|tak|روپے)/i,
  );
  const raw = money?.[1] ?? money?.[2] ?? t.match(/\b(\d{3,6})\b/)?.[1];
  if (!raw) return null;
  const n = Number(raw.replace(/,/g, ''));
  return n >= 100 && n <= 1_000_000 ? Math.round(n / 50) * 50 : null;
}

function findArea(t: string): Area | null {
  const norm = t.toLowerCase().replace(/\s*-\s*/g, '-');
  // Sectors like G-11 are often said "G 11" or "g eleven"; normalise "g 11" → "g-11".
  const sector = norm.replace(/\b([a-i])\s?(\d{1,2})\b/g, '$1-$2');
  return (
    AREAS.find((a) => sector.includes(a.name.toLowerCase())) ??
    AREAS.find((a) => a.name.length > 4 && norm.includes(a.name.toLowerCase())) ??
    null
  );
}

function addDays(days: number, today = new Date()): string {
  const d = new Date(today.getTime() + 5 * 3600_000); // PKT
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Short title from the spoken sentence: drop money, day and place words, keep the job. */
function makeTitle(t: string, area: Area | null): string {
  let s = t
    .replace(
      /(?:rs\.?|rupees?|rupay|rupaye)\s*[\d,]+|[\d,]+\s*(?:rs|rupees?|rupay|rupaye|tak|k)\b|\d+\s*(hazar|hazaar|thousand)/gi,
      ' ',
    )
    .replace(
      /\b(today|tomorrow|aaj|aj|kal|parson|parso|morning|evening|afternoon|subah|shaam|sham|raat|dopahar)\b/gi,
      ' ',
    )
    .replace(
      /\b(mujhe|mujhay|please|plz|chahiye|chahye|hai|hain|ka|ki|ke|ko|mein|me|main|i need|need|someone|koi)\b/gi,
      ' ',
    );
  if (area) s = s.replace(new RegExp(area.name.replace('-', '\\s?-?\\s?'), 'i'), ' ');
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const title = s.charAt(0).toUpperCase() + s.slice(1);
  return title.length > 80 ? `${title.slice(0, 77)}…` : title;
}

export function parseSpokenTask(input: string, categories: CategoryNode[]): SpokenTask {
  const text = input.replace(/[۰-۹٠-٩]/g, (c) => URDU_DIGITS[c] ?? c).trim();
  const area = findArea(text);
  let dueDate: string | null = null;
  for (const [re, days] of DAY_WORDS.slice().reverse()) if (re.test(text)) dueDate = addDays(days);
  const timeOfDay = TIME_WORDS.find(([re]) => re.test(text))?.[1] ?? null;
  const budget = parseBudget(text.replace(/\b[a-i]-?\s?\d{1,2}\b/gi, ' '));
  const title = makeTitle(text, area);
  const cat = suggestCategory(text, categories);
  const isOnline = /\b(online|remote|zoom|video call)\b/i.test(text) && !area;
  return {
    title: title.length >= 10 ? title : text.slice(0, 80),
    details: text.charAt(0).toUpperCase() + text.slice(1),
    categoryId: cat?.id ?? null,
    area,
    dueDate,
    timeOfDay,
    budget,
    isOnline,
  };
}
