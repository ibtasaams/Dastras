/**
 * CLAUDE.md rule 2: status columns are written only through core/state.
 * Scans apps/api/src for inserts/updates of state-machine tables that mention `status`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ALL_MACHINES } from '../src/core/state';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const ALLOWED_DIR = path.join(SRC, 'core', 'state');
// The seed creates rows with DB-default statuses only; it is not exempt, just scanned like the rest.
const TABLES = [...new Set(ALL_MACHINES.map((m) => m.table))];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const full = path.join(dir, f);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith('.ts') ? [full] : [];
  });
}

/** Text of each insertInto/updateTable call on a machine table, up to its execute*. */
export function findStatusWrites(source: string): string[] {
  const hits: string[] = [];
  const tableAlt = TABLES.join('|');
  const start = new RegExp(
    `\\.(insertInto|updateTable)\\(\\s*['"\`](${tableAlt})['"\`]\\s*\\)`,
    'g',
  );
  for (const m of source.matchAll(start)) {
    const rest = source.slice(m.index);
    const end = rest.search(/\.execute(TakeFirst(OrThrow)?)?\(/);
    const chunk = end === -1 ? rest.slice(0, 2000) : rest.slice(0, end);
    if (/\bstatus\b/.test(chunk)) hits.push(chunk.slice(0, 160));
  }
  const raw = new RegExp(`\\b(UPDATE|INSERT\\s+INTO)\\s+(${tableAlt})\\b[^;]*\\bstatus\\b`, 'gi');
  for (const m of source.matchAll(raw)) hits.push(m[0].slice(0, 160));
  return hits;
}

describe('status columns are only written in core/state (rule 2)', () => {
  it('the detector catches a direct status write', () => {
    expect(
      findStatusWrites(`db.updateTable('tasks').set({ status: 'CLOSED' }).execute()`),
    ).toHaveLength(1);
    expect(findStatusWrites('await sql`UPDATE offers SET status = ${s}`')).toHaveLength(1);
    expect(findStatusWrites(`db.updateTable('tasks').set({ title: 'x' }).execute()`)).toHaveLength(
      0,
    );
    // `where('status', …)` in a select is a read, not a write
    expect(
      findStatusWrites(`db.selectFrom('tasks').where('status', '=', 'OPEN').execute()`),
    ).toHaveLength(0);
  });

  it('no file outside core/state writes a status column', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      if (file.startsWith(ALLOWED_DIR)) continue;
      for (const hit of findStatusWrites(readFileSync(file, 'utf8'))) {
        offenders.push(`${path.relative(SRC, file)}: ${hit.replace(/\s+/g, ' ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
