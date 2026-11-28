import { describe, expect, it } from 'vitest';
import type { CategoryNode } from './dto';
import { parseSpokenTask } from './voice-task';

const cats = [
  {
    id: 'c-plumb',
    slug: 'plumbing',
    nameEn: 'Plumbing',
    nameUr: 'پلمبر',
    icon: null,
    budgetMin: 1000,
    budgetMax: 5000,
    keywords: ['tap', 'nalka', 'leak', 'pipe', 'plumber'],
    children: [],
  },
] as CategoryNode[];

describe('Voice-to-Task parser', () => {
  it('Roman Urdu: area, day, time, budget and category', () => {
    const t = parseSpokenTask('kal subah G 11 mein nalka leak theek karna hai 2000 tak', cats);
    expect(t.area?.name).toBe('G-11');
    expect(t.timeOfDay).toBe('morning');
    expect(t.budget).toBe(2000);
    expect(t.categoryId).toBe('c-plumb');
    expect(t.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(t.title.toLowerCase()).toContain('nalka');
  });
  it('English with "k" amounts and hazar words', () => {
    expect(parseSpokenTask('fix kitchen tap in F-7 for 3k', cats).budget).toBe(3000);
    expect(parseSpokenTask('do hazar mein tap theek', cats).budget).toBe(2000);
    expect(parseSpokenTask('tap repair today evening', cats).timeOfDay).toBe('evening');
  });
  it('Urdu digits are understood and a sector number is not a budget', () => {
    expect(parseSpokenTask('نلکا ٹھیک کرنا ہے ۲۵۰۰ روپے', cats).budget).toBe(2500);
    expect(parseSpokenTask('fix tap in G-11', cats).budget).toBeNull();
  });
});
