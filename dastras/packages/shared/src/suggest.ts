import type { CategoryNode } from './dto';

/**
 * S10 step 1: suggest a category from the title's words (English + Roman Urdu keywords).
 * Runs in the browser, so the suggestion appears as the user types.
 */
export function suggestCategory(title: string, categories: CategoryNode[]): CategoryNode | null {
  const text = ` ${title.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ')} `;
  let best: { cat: CategoryNode; score: number } | null = null;
  for (const cat of categories) {
    let score = 0;
    const words = [
      ...cat.keywords,
      cat.nameEn.toLowerCase(),
      ...cat.children.map((c) => c.nameEn.toLowerCase()),
    ];
    for (const kw of words) {
      const k = kw.toLowerCase().trim();
      if (!k) continue;
      if (text.includes(` ${k} `)) score += 2;
      else if (k.length >= 4 && text.includes(` ${k}`)) score += 1; // prefix: "plumber" ~ "plumb"
    }
    if (score > 0 && (!best || score > best.score)) best = { cat, score };
  }
  return best?.cat ?? null;
}
