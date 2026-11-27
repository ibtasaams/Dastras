-- Phase 9: task alerts (§19.6) and rebooking (§16.5, S27).

-- §19.6 inverted index. Without Redis, Postgres GIN indexes on the arrays play the role of
-- alert:kw:{word} and alert:cat:{id}: `keywords && $words` and `category_ids @> ARRAY[$cat]`.
CREATE INDEX IF NOT EXISTS task_alerts_keywords ON task_alerts USING GIN (keywords) WHERE active;
CREATE INDEX IF NOT EXISTS task_alerts_categories ON task_alerts USING GIN (category_ids) WHERE active;
ALTER TABLE task_alerts ADD COLUMN IF NOT EXISTS label text;
ALTER TABLE task_alerts ADD COLUMN IF NOT EXISTS area_text text;

-- Rebooking: the private task a Tasker offers back to a past Customer.
ALTER TABLE rebooking_requests ADD COLUMN IF NOT EXISTS task_id uuid REFERENCES tasks(id);
CREATE INDEX IF NOT EXISTS rebooking_tasker ON rebooking_requests (tasker_id, status);
CREATE INDEX IF NOT EXISTS rebooking_customer ON rebooking_requests (customer_id, status);
