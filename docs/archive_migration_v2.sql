-- Archive v2: lets single OVERDUE tasks (one due date of a rule) be archived.
-- Run this ONCE in the Supabase SQL editor. (docs/archive_migration.sql must already be run.)
-- Archived rows are hidden from every list. History (task_logs) is never deleted.

CREATE TABLE IF NOT EXISTS public.archived_occurrences (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  rule_id uuid NOT NULL REFERENCES public.schedule_rules(id) ON DELETE CASCADE,
  due_date date NOT NULL,
  archived_by uuid REFERENCES auth.users(id),
  archived_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT archived_occurrences_unique UNIQUE (rule_id, due_date)
);

CREATE INDEX IF NOT EXISTS archived_occurrences_rule_idx ON public.archived_occurrences (rule_id);

ALTER TABLE public.archived_occurrences ENABLE ROW LEVEL SECURITY;

-- Everyone signed in must READ it (workers need it to hide archived tasks).
DROP POLICY IF EXISTS archived_occurrences_read ON public.archived_occurrences;
CREATE POLICY archived_occurrences_read ON public.archived_occurrences
  FOR SELECT TO authenticated USING (true);

-- Only admins can archive / restore.
-- (public.is_admin() already exists in your project; it is used by docs/site_map_config.sql.)
DROP POLICY IF EXISTS archived_occurrences_admin_write ON public.archived_occurrences;
CREATE POLICY archived_occurrences_admin_write ON public.archived_occurrences
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
