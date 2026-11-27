/**
 * Demo profile pictures (Phase 10 seed): initials on a brand-coloured circle, rendered with
 * sharp into the public uploads folder. Taskers need a photo before they can make offers
 * (S18), so the seeded Taskers must have one for the live demo.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { Kysely } from 'kysely';
import type { Database } from './types';
import { DEMO_USERS } from './seed';

const COLOURS = ['#c0531a', '#1b365d', '#1f6b45', '#7f3510', '#24426f', '#a14414'];

export async function seedDemoAvatars(
  db: Kysely<Database>,
  uploadDir: string,
  publicBaseUrl: string,
): Promise<number> {
  const dir = path.join(uploadDir, 'demo');
  await mkdir(dir, { recursive: true });
  let n = 0;
  for (const [i, u] of DEMO_USERS.entries()) {
    const initials = `${u.first[0] ?? ''}${u.last[0] ?? ''}`.toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
      <rect width="256" height="256" fill="${COLOURS[i % COLOURS.length]}"/>
      <text x="128" y="128" dy="0.35em" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
        font-size="104" font-weight="700" fill="#ffffff">${initials}</text></svg>`;
    const file = `${u.key}.webp`;
    await writeFile(path.join(dir, file), await sharp(Buffer.from(svg)).webp().toBuffer());
    await db
      .updateTable('users')
      .set({ avatar_url: `${publicBaseUrl}/uploads/demo/${file}` })
      .where('phone', '=', u.phone)
      .where('avatar_url', 'is', null)
      .execute();
    n++;
  }
  return n;
}
