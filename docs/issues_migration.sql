-- Issues v1: issues are reported separately from task completion.
-- Run this ONCE in the Supabase SQL editor. Safe to run again.
--
-- What it does
--   1. Creates public.task_issues (one row per reported issue, many per task allowed).
--   2. Links every issue to its task (rule_id + due_date), its worker group and, once the
--      group submits, its daily report (daily_report_id).
--   3. Keeps daily_reports.issues_count in sync, without touching submit_daily_report().
--   4. Copies your existing "issue" task logs into the new table so the Issues menu is not empty.
-- Photos use the existing private "task-photos" bucket (paths: <rule_id>/<due_date>/<file>.jpg),
-- so your existing storage policies keep working.

-- ---------------------------------------------------------------- table
CREATE TABLE IF NOT EXISTS public.task_issues (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  rule_id uuid NOT NULL REFERENCES public.schedule_rules(id) ON DELETE CASCADE,
  due_date date NOT NULL,
  worker_group_id uuid REFERENCES public.worker_groups(id) ON DELETE SET NULL,
  daily_report_id uuid REFERENCES public.daily_reports(id) ON DELETE SET NULL,
  description text NOT NULL CHECK (length(btrim(description)) > 0),
  remarks text,
  photo_paths text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(photo_paths) <= 3),
  status text NOT NULL DEFAULT 'open' CHECK (status = ANY (ARRAY['open'::text, 'in_progress'::text, 'resolved'::text])),
  reported_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reported_at timestamptz NOT NULL DEFAULT now(),
  admin_remarks text,
  status_updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status_updated_at timestamptz,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  legacy_log_id uuid UNIQUE REFERENCES public.task_logs(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS task_issues_group_date_idx ON public.task_issues (worker_group_id, due_date);
CREATE INDEX IF NOT EXISTS task_issues_rule_date_idx ON public.task_issues (rule_id, due_date);
CREATE INDEX IF NOT EXISTS task_issues_status_idx ON public.task_issues (status);
CREATE INDEX IF NOT EXISTS task_issues_report_idx ON public.task_issues (daily_report_id);

-- ---------------------------------------------------------------- helpers
CREATE OR REPLACE FUNCTION public.issues_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin');
$$;

CREATE OR REPLACE FUNCTION public.issues_my_group() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT group_id FROM public.worker_group_members WHERE user_id = auth.uid() LIMIT 1;
$$;

-- ---------------------------------------------------------------- RLS
ALTER TABLE public.task_issues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS task_issues_select ON public.task_issues;
CREATE POLICY task_issues_select ON public.task_issues FOR SELECT TO authenticated
  USING (public.issues_is_admin() OR worker_group_id = public.issues_my_group());

-- Workers report issues for their own group only, as themselves.
DROP POLICY IF EXISTS task_issues_insert ON public.task_issues;
CREATE POLICY task_issues_insert ON public.task_issues FOR INSERT TO authenticated
  WITH CHECK (
    public.issues_is_admin()
    OR (reported_by = auth.uid() AND worker_group_id = public.issues_my_group() AND status = 'open')
  );

-- Only admins change the status / remarks.
DROP POLICY IF EXISTS task_issues_admin_update ON public.task_issues;
CREATE POLICY task_issues_admin_update ON public.task_issues FOR UPDATE TO authenticated
  USING (public.issues_is_admin()) WITH CHECK (public.issues_is_admin());

DROP POLICY IF EXISTS task_issues_admin_delete ON public.task_issues;
CREATE POLICY task_issues_admin_delete ON public.task_issues FOR DELETE TO authenticated
  USING (public.issues_is_admin());

-- ---------------------------------------------------------------- triggers
-- Fill group + report link on insert; stamp who/when on status changes.
CREATE OR REPLACE FUNCTION public.task_issues_before_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.worker_group_id IS NULL THEN
      SELECT worker_group_id INTO NEW.worker_group_id FROM public.schedule_rules WHERE id = NEW.rule_id;
    END IF;
    IF NEW.reported_by IS NULL THEN NEW.reported_by := auth.uid(); END IF;
    SELECT id INTO NEW.daily_report_id FROM public.daily_reports
      WHERE worker_group_id = NEW.worker_group_id AND report_date = NEW.due_date
        AND status IN ('submitted', 'reviewed', 'returned')
      LIMIT 1;
    IF NEW.status = 'resolved' AND NEW.resolved_at IS NULL THEN NEW.resolved_at := now(); END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status IS DISTINCT FROM OLD.status OR NEW.admin_remarks IS DISTINCT FROM OLD.admin_remarks THEN
      NEW.status_updated_by := auth.uid();
      NEW.status_updated_at := now();
    END IF;
    IF NEW.status = 'resolved' AND OLD.status <> 'resolved' THEN
      NEW.resolved_by := auth.uid();
      NEW.resolved_at := now();
    ELSIF NEW.status <> 'resolved' AND OLD.status = 'resolved' THEN
      NEW.resolved_by := NULL;
      NEW.resolved_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS task_issues_before_write ON public.task_issues;
CREATE TRIGGER task_issues_before_write BEFORE INSERT OR UPDATE ON public.task_issues
  FOR EACH ROW EXECUTE FUNCTION public.task_issues_before_write();

-- Keep daily_reports.issues_count = new issues + legacy "issue" task logs for that group/day.
CREATE OR REPLACE FUNCTION public.sync_report_issue_count(p_group uuid, p_date date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_new int;
  v_legacy int;
BEGIN
  IF p_group IS NULL OR p_date IS NULL THEN RETURN; END IF;
  SELECT count(*) INTO v_new FROM public.task_issues WHERE worker_group_id = p_group AND due_date = p_date;
  SELECT count(*) INTO v_legacy FROM public.task_logs l
    JOIN public.schedule_rules r ON r.id = l.rule_id
    WHERE r.worker_group_id = p_group AND l.due_date = p_date AND l.result = 'issue'
      AND NOT EXISTS (SELECT 1 FROM public.task_issues i WHERE i.legacy_log_id = l.id);
  UPDATE public.daily_reports
     SET issues_count = v_new + v_legacy
   WHERE worker_group_id = p_group AND report_date = p_date
     AND issues_count IS DISTINCT FROM (v_new + v_legacy);
END $$;

CREATE OR REPLACE FUNCTION public.task_issues_after_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.sync_report_issue_count(OLD.worker_group_id, OLD.due_date);
    RETURN OLD;
  END IF;
  PERFORM public.sync_report_issue_count(NEW.worker_group_id, NEW.due_date);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS task_issues_after_write ON public.task_issues;
CREATE TRIGGER task_issues_after_write AFTER INSERT OR UPDATE OF worker_group_id, due_date OR DELETE ON public.task_issues
  FOR EACH ROW EXECUTE FUNCTION public.task_issues_after_write();

-- When a daily report is created/submitted, attach that day's issues to it and fix its count.
CREATE OR REPLACE FUNCTION public.daily_reports_link_issues() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  UPDATE public.task_issues SET daily_report_id = NEW.id
   WHERE worker_group_id = NEW.worker_group_id AND due_date = NEW.report_date
     AND daily_report_id IS DISTINCT FROM NEW.id;
  PERFORM public.sync_report_issue_count(NEW.worker_group_id, NEW.report_date);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS daily_reports_link_issues ON public.daily_reports;
CREATE TRIGGER daily_reports_link_issues AFTER INSERT OR UPDATE ON public.daily_reports
  FOR EACH ROW EXECUTE FUNCTION public.daily_reports_link_issues();

-- ---------------------------------------------------------------- copy existing issue logs
INSERT INTO public.task_issues
  (rule_id, due_date, worker_group_id, description, photo_paths, status, reported_by, reported_at,
   resolved_by, resolved_at, admin_remarks, legacy_log_id)
SELECT l.rule_id, l.due_date, r.worker_group_id,
       COALESCE(NULLIF(btrim(l.notes), ''), 'Issue reported (no description)'),
       COALESCE(l.photo_paths, '{}'::text[]),
       CASE WHEN l.issue_resolved_at IS NOT NULL THEN 'resolved' ELSE 'open' END,
       (SELECT p.id FROM public.profiles p WHERE p.id = l.done_by),
       l.done_at,
       (SELECT p.id FROM public.profiles p WHERE p.id = l.issue_resolved_by),
       l.issue_resolved_at, l.issue_resolution, l.id
  FROM public.task_logs l
  JOIN public.schedule_rules r ON r.id = l.rule_id
 WHERE l.result = 'issue'
ON CONFLICT (legacy_log_id) DO NOTHING;

-- link the copied issues to their reports
UPDATE public.task_issues i SET daily_report_id = d.id
  FROM public.daily_reports d
 WHERE i.daily_report_id IS NULL AND d.worker_group_id = i.worker_group_id AND d.report_date = i.due_date
   AND d.status IN ('submitted', 'reviewed', 'returned');
