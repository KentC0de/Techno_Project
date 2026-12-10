-- TASK PANELS: lets a worker pick which site-map panels a task covers (Module Cleaning, Grass Cutting, Under-table).
-- Run once in the Supabase SQL editor. Safe to re-run.
-- The admin Site Map turns a panel green only after the admin approves the task that picked it.

create table if not exists public.task_panels (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid not null references public.schedule_rules(id) on delete cascade,
  due_date date not null,
  cell_id uuid not null references public.site_map_cells(id) on delete cascade,
  selected_by uuid references auth.users(id),
  selected_at timestamptz not null default now(),
  unique (rule_id, due_date, cell_id)
);

create index if not exists task_panels_rule_date on public.task_panels (rule_id, due_date);

alter table public.task_panels enable row level security;

drop policy if exists "task_panels read" on public.task_panels;
create policy "task_panels read" on public.task_panels
  for select to authenticated using (true);

drop policy if exists "task_panels insert" on public.task_panels;
create policy "task_panels insert" on public.task_panels
  for insert to authenticated with check (selected_by = auth.uid());

drop policy if exists "task_panels delete" on public.task_panels;
create policy "task_panels delete" on public.task_panels
  for delete to authenticated
  using (
    selected_by = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );
