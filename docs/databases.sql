-- WARNING: This schema is for context only and is not meant to be run.
-- Table order and constraints may not be valid for execution.

CREATE TABLE public.profiles (
  id uuid NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL DEFAULT 'worker'::text CHECK (role = ANY (ARRAY['admin'::text, 'worker'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'active'::text CHECK (status = ANY (ARRAY['active'::text, 'disabled'::text])),
  disabled_at timestamp with time zone,
  disabled_by uuid,
  disabled_reason text,
  CONSTRAINT profiles_pkey PRIMARY KEY (id),
  CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id),
  CONSTRAINT profiles_disabled_by_fkey FOREIGN KEY (disabled_by) REFERENCES auth.users(id)
);
CREATE TABLE public.categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  CONSTRAINT categories_pkey PRIMARY KEY (id)
);
CREATE TABLE public.groups (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL,
  item_no integer NOT NULL,
  name text NOT NULL,
  CONSTRAINT groups_pkey PRIMARY KEY (id),
  CONSTRAINT groups_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id)
);
CREATE TABLE public.equipment (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL,
  name text NOT NULL,
  area text CHECK ((area = ANY (ARRAY['Area 1'::text, 'Area 2'::text, 'Area 3'::text])) OR area IS NULL),
  unit_count integer NOT NULL DEFAULT 1,
  default_freq ARRAY NOT NULL DEFAULT '{}'::text[],
  is_active boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  CONSTRAINT equipment_pkey PRIMARY KEY (id),
  CONSTRAINT equipment_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.groups(id)
);
CREATE TABLE public.schedule_rules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  equipment_id uuid NOT NULL,
  frequency text NOT NULL CHECK (frequency = ANY (ARRAY['d'::text, 'w'::text, 'M'::text, 'Q'::text, 'SA'::text])),
  start_date date NOT NULL,
  end_date date,
  weekday integer CHECK (weekday >= 1 AND weekday <= 7 OR weekday IS NULL),
  notes text,
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  worker_group_id uuid,
  is_archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  CONSTRAINT schedule_rules_pkey PRIMARY KEY (id),
  CONSTRAINT schedule_rules_equipment_id_fkey FOREIGN KEY (equipment_id) REFERENCES public.equipment(id),
  CONSTRAINT schedule_rules_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT schedule_rules_worker_group_id_fkey FOREIGN KEY (worker_group_id) REFERENCES public.worker_groups(id)
);
CREATE TABLE public.task_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'submitted'::text, 'done'::text, 'rejected'::text])),
  notes text,
  done_by uuid,
  done_at timestamp with time zone NOT NULL DEFAULT now(),
  submitted_at timestamp with time zone,
  approved_by uuid,
  approved_at timestamp with time zone,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  review_note text,
  result text NOT NULL DEFAULT 'completed'::text CHECK (result = ANY (ARRAY['completed'::text, 'issue'::text])),
  issue_resolved_by uuid,
  issue_resolved_at timestamp with time zone,
  issue_resolution text,
  photo_paths ARRAY NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(photo_paths) <= 3),
  CONSTRAINT task_logs_pkey PRIMARY KEY (id),
  CONSTRAINT task_logs_done_by_fkey FOREIGN KEY (done_by) REFERENCES auth.users(id),
  CONSTRAINT task_logs_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES auth.users(id),
  CONSTRAINT task_logs_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id),
  CONSTRAINT task_logs_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.schedule_rules(id),
  CONSTRAINT task_logs_issue_resolved_by_fkey FOREIGN KEY (issue_resolved_by) REFERENCES auth.users(id)
);
CREATE TABLE public.activity_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid,
  user_name text,
  user_role text,
  action text NOT NULL,
  entity_type text,
  entity_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  platform text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  location text,
  summary text,
  CONSTRAINT activity_logs_pkey PRIMARY KEY (id),
  CONSTRAINT activity_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id)
);
CREATE TABLE public.app_settings (
  id integer NOT NULL DEFAULT 1 CHECK (id = 1),
  maintenance_mode boolean NOT NULL DEFAULT false,
  maintenance_message text NOT NULL DEFAULT 'The app is under maintenance. Please come back later.'::text,
  support_contact text,
  updated_by uuid,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT app_settings_pkey PRIMARY KEY (id),
  CONSTRAINT app_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE TABLE public.rule_assignments (
  rule_id uuid NOT NULL,
  user_id uuid NOT NULL,
  assigned_by uuid,
  assigned_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT rule_assignments_pkey PRIMARY KEY (rule_id, user_id),
  CONSTRAINT rule_assignments_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.schedule_rules(id),
  CONSTRAINT rule_assignments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id),
  CONSTRAINT rule_assignments_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES auth.users(id)
);
CREATE TABLE public.worker_groups (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  color text NOT NULL DEFAULT '#0EA5E9'::text,
  shift_label text,
  shift_start time without time zone,
  shift_end time without time zone,
  work_days ARRAY NOT NULL DEFAULT '{1,2,3,4,5}'::integer[] CHECK (work_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT worker_groups_pkey PRIMARY KEY (id),
  CONSTRAINT worker_groups_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id)
);
CREATE TABLE public.worker_group_members (
  user_id uuid NOT NULL,
  group_id uuid NOT NULL,
  added_by uuid,
  added_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT worker_group_members_pkey PRIMARY KEY (user_id),
  CONSTRAINT worker_group_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id),
  CONSTRAINT worker_group_members_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.worker_groups(id),
  CONSTRAINT worker_group_members_added_by_fkey FOREIGN KEY (added_by) REFERENCES auth.users(id)
);
CREATE TABLE public._bak_groups (
  id uuid,
  category_id uuid,
  item_no integer,
  name text
);
CREATE TABLE public._bak_equipment (
  id uuid,
  group_id uuid,
  name text,
  area text,
  unit_count integer,
  default_freq ARRAY,
  is_active boolean
);
CREATE TABLE public._bak_rules (
  id uuid,
  equipment_id uuid,
  frequency text,
  start_date date,
  end_date date,
  weekday integer,
  notes text,
  created_by uuid,
  created_at timestamp with time zone,
  worker_group_id uuid
);
CREATE TABLE public.notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type text NOT NULL,
  title text NOT NULL,
  body text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT notifications_pkey PRIMARY KEY (id),
  CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id)
);
CREATE TABLE public.daily_reports (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  worker_group_id uuid NOT NULL,
  report_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'submitted'::text, 'reviewed'::text, 'returned'::text])),
  tasks_assigned integer NOT NULL DEFAULT 0,
  tasks_completed integer NOT NULL DEFAULT 0,
  tasks_pending integer NOT NULL DEFAULT 0,
  issues_count integer NOT NULL DEFAULT 0,
  worker_note text,
  submitted_by uuid,
  submitted_at timestamp with time zone,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  review_remarks text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT daily_reports_pkey PRIMARY KEY (id),
  CONSTRAINT daily_reports_worker_group_id_fkey FOREIGN KEY (worker_group_id) REFERENCES public.worker_groups(id),
  CONSTRAINT daily_reports_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES auth.users(id),
  CONSTRAINT daily_reports_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id)
);
CREATE TABLE public.site_map_cells (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  area text NOT NULL CHECK (area = ANY (ARRAY['Area 1'::text, 'Area 2'::text, 'Area 3'::text])),
  row_no integer NOT NULL,
  col_no integer NOT NULL,
  label text NOT NULL,
  kind text NOT NULL DEFAULT 'table'::text CHECK (kind = ANY (ARRAY['table'::text, 'pathway'::text, 'label'::text, 'inverter'::text])),
  inverter_no integer,
  CONSTRAINT site_map_cells_pkey PRIMARY KEY (id)
);
CREATE TABLE public.cleaning_targets (
  activity text NOT NULL CHECK (activity = ANY (ARRAY['module'::text, 'pathway'::text, 'undertable'::text])),
  cycles_per_year integer NOT NULL,
  rounds_per_cycle integer NOT NULL,
  target_per_round integer NOT NULL,
  confirmed boolean NOT NULL DEFAULT false,
  CONSTRAINT cleaning_targets_pkey PRIMARY KEY (activity)
);
CREATE TABLE public.cleaning_records (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  cell_id uuid NOT NULL,
  activity text NOT NULL CHECK (activity = ANY (ARRAY['module'::text, 'pathway'::text, 'undertable'::text])),
  cycle integer NOT NULL CHECK (cycle >= 1 AND cycle <= 12),
  round integer NOT NULL DEFAULT 1 CHECK (round >= 1 AND round <= 4),
  remarks text,
  recorded_by uuid,
  recorded_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT cleaning_records_pkey PRIMARY KEY (id),
  CONSTRAINT cleaning_records_cell_id_fkey FOREIGN KEY (cell_id) REFERENCES public.site_map_cells(id),
  CONSTRAINT cleaning_records_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES auth.users(id)
);
CREATE TABLE public.cleaning_cycles (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  activity text NOT NULL CHECK (activity = ANY (ARRAY['module'::text, 'pathway'::text, 'undertable'::text])),
  cycle_no integer NOT NULL CHECK (cycle_no >= 1 AND cycle_no <= 12),
  name text,
  start_date date,
  end_date date,
  updated_by uuid,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT cleaning_cycles_pkey PRIMARY KEY (id),
  CONSTRAINT cleaning_cycles_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE TABLE public.cleaning_config_log (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  action text NOT NULL,
  activity text,
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  changed_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT cleaning_config_log_pkey PRIMARY KEY (id)
);
CREATE TABLE public.task_issues (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL,
  due_date date NOT NULL,
  worker_group_id uuid,
  daily_report_id uuid,
  description text NOT NULL CHECK (length(btrim(description)) > 0),
  remarks text,
  photo_paths ARRAY NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(photo_paths) <= 3),
  status text NOT NULL DEFAULT 'open'::text CHECK (status = ANY (ARRAY['open'::text, 'in_progress'::text, 'resolved'::text])),
  reported_by uuid,
  reported_at timestamp with time zone NOT NULL DEFAULT now(),
  admin_remarks text,
  status_updated_by uuid,
  status_updated_at timestamp with time zone,
  resolved_by uuid,
  resolved_at timestamp with time zone,
  legacy_log_id uuid UNIQUE,
  CONSTRAINT task_issues_pkey PRIMARY KEY (id),
  CONSTRAINT task_issues_daily_report_id_fkey FOREIGN KEY (daily_report_id) REFERENCES public.daily_reports(id),
  CONSTRAINT task_issues_reported_by_fkey FOREIGN KEY (reported_by) REFERENCES public.profiles(id),
  CONSTRAINT task_issues_status_updated_by_fkey FOREIGN KEY (status_updated_by) REFERENCES public.profiles(id),
  CONSTRAINT task_issues_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.profiles(id),
  CONSTRAINT task_issues_legacy_log_id_fkey FOREIGN KEY (legacy_log_id) REFERENCES public.task_logs(id),
  CONSTRAINT task_issues_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.schedule_rules(id),
  CONSTRAINT task_issues_worker_group_id_fkey FOREIGN KEY (worker_group_id) REFERENCES public.worker_groups(id)
);
CREATE TABLE public.task_panels (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL,
  due_date date NOT NULL,
  cell_id uuid NOT NULL,
  selected_by uuid,
  selected_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT task_panels_pkey PRIMARY KEY (id),
  CONSTRAINT task_panels_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.schedule_rules(id),
  CONSTRAINT task_panels_cell_id_fkey FOREIGN KEY (cell_id) REFERENCES public.site_map_cells(id),
  CONSTRAINT task_panels_selected_by_fkey FOREIGN KEY (selected_by) REFERENCES auth.users(id)
);