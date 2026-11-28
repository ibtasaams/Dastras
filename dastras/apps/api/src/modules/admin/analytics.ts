/** A01 analytics: 30 days (PKT) of payments, Dastras revenue and demand. */
import { sql } from 'kysely';
import type { DB } from '../../db/client';

export async function dailyAnalytics(db: DB) {
  return sql<{ day: string; gmv: string; revenue: string; posted: number; assigned: number }>`
    WITH d AS (
      SELECT generate_series((now() AT TIME ZONE 'Asia/Karachi')::date - 29,
                             (now() AT TIME ZONE 'Asia/Karachi')::date, interval '1 day')::date AS day
    )
    SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
      COALESCE((SELECT SUM(p.amount + p.credits_used) FROM payments p
        WHERE p.status = 'SUCCEEDED' AND p.purpose IN ('task', 'price_increase')
          AND (p.created_at AT TIME ZONE 'Asia/Karachi')::date = d.day), 0)::bigint AS gmv,
      COALESCE((SELECT -SUM(l.amount) FROM ledger_lines l JOIN ledger_entries e ON e.id = l.entry_id
        WHERE l.account_code LIKE 'revenue:%'
          AND (e.created_at AT TIME ZONE 'Asia/Karachi')::date = d.day), 0)::bigint AS revenue,
      (SELECT count(*) FROM tasks t
        WHERE (t.posted_at AT TIME ZONE 'Asia/Karachi')::date = d.day)::int AS posted,
      (SELECT count(*) FROM tasks t
        WHERE (t.assigned_at AT TIME ZONE 'Asia/Karachi')::date = d.day)::int AS assigned
    FROM d ORDER BY d.day`.execute(db);
}

export async function topCategories(db: DB) {
  return sql<{ name: string; n: number }>`
    SELECT COALESCE(p.name_en, c.name_en, 'Other') AS name, count(*)::int AS n
    FROM tasks t
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN categories p ON p.id = c.parent_id
    WHERE t.posted_at > now() - interval '30 days'
    GROUP BY 1 ORDER BY 2 DESC LIMIT 6`.execute(db);
}
