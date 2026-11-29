-- Archive support for equipment and tasks (schedule rules).
-- Run this ONCE in the Supabase SQL editor BEFORE opening the new build.
-- Archived rows are hidden from the schedule, dashboard, reports and task forms.
-- History (task_logs) is never deleted.

ALTER TABLE public.equipment
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE public.schedule_rules
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS equipment_is_archived_idx ON public.equipment (is_archived);
CREATE INDEX IF NOT EXISTS schedule_rules_is_archived_idx ON public.schedule_rules (is_archived);
