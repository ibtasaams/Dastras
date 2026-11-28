-- Live job tracker: the assigned Tasker's progress (insert-only history, not a status column).
CREATE TABLE IF NOT EXISTS job_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('on_the_way', 'arrived', 'started')),
  eta_minutes smallint CHECK (eta_minutes BETWEEN 1 AND 240),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_updates_task ON job_updates (task_id, created_at);
