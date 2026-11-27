/** Phase 9: task alerts (§19.6, S09 alerts tab, S19 "Set up a task alert"). */
import { z } from 'zod';

const STOP = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'for',
  'to',
  'of',
  'in',
  'on',
  'at',
  'my',
  'me',
  'i',
  'is',
  'with',
  'need',
  'needed',
  'some',
  'new',
  'please',
  'help',
  'ka',
  'ki',
  'ke',
  'ko',
  'hai',
  'mein',
  'aur',
  'karna',
  'karni',
  'chahiye',
  'se',
  'ya',
]);

/** Light stemmer: lowercase, plural / -ing / -ed endings off. Same on both sides of the match. */
export function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && w.endsWith('es') && /(ch|sh|x|s)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  return w;
}

/** tokenize + drop stop-words + stem; keeps Urdu letters as words. */
export function alertWords(text: string): string[] {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOP.has(w))
    .map(stem);
  return [...new Set(words)];
}

export const ALERT_MODES = ['in_person', 'online', 'both'] as const;

export const TaskAlertSchema = z
  .object({
    keywords: z.string().trim().max(120).default(''),
    categoryId: z.string().uuid().nullable().default(null),
    areaName: z.string().max(60).nullable().default(null),
    radiusKm: z.number().int().min(1).max(200).default(10),
    mode: z.enum(ALERT_MODES).default('both'),
  })
  .refine((a) => alertWords(a.keywords).length > 0 || a.categoryId, {
    message: 'Add a keyword or pick a category',
    path: ['keywords'],
  });
export type TaskAlertInput = z.input<typeof TaskAlertSchema>;

export interface TaskAlertDTO {
  id: string;
  label: string;
  keywords: string[];
  category: { id: string; nameEn: string } | null;
  areaText: string | null;
  radiusKm: number;
  mode: (typeof ALERT_MODES)[number];
  active: boolean;
  createdAt: string;
}

export const MAX_ALERTS = 10;
export const ALERTS_PER_DAY = 20;
