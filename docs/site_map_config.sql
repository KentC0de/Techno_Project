-- CLEANING CYCLE CONFIGURATION (safe to re-run)
-- Quotas stay in public.cleaning_targets. This adds the cycle schedule and a change log.

create table if not exists public.cleaning_cycles (
  id uuid primary key default gen_random_uuid(),
  activity text not null check (activity in ('module','pathway','undertable')),
  cycle_no integer not null check (cycle_no between 1 and 12),
  name text,
  start_date date,
  end_date date,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  unique (activity, cycle_no),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table if not exists public.cleaning_config_log (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  action text not null,
  activity text,
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

alter table public.cleaning_cycles enable row level security;
alter table public.cleaning_config_log enable row level security;

drop policy if exists "cycles read" on public.cleaning_cycles;
create policy "cycles read" on public.cleaning_cycles for select to authenticated using (true);
drop policy if exists "cycles admin write" on public.cleaning_cycles;
create policy "cycles admin write" on public.cleaning_cycles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "config log admin read" on public.cleaning_config_log;
create policy "config log admin read" on public.cleaning_config_log for select to authenticated
  using (public.is_admin());

-- every change to quotas or cycle dates keeps the previous values and who changed them
create or replace function public.log_cleaning_config() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.cleaning_config_log (table_name, action, activity, old_data, new_data, changed_by)
  values (
    tg_table_name, tg_op,
    coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'activity', null),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end,
    (select auth.uid())
  );
  return null;
end $$;

drop trigger if exists trg_log_cleaning_targets on public.cleaning_targets;
create trigger trg_log_cleaning_targets after insert or update or delete on public.cleaning_targets
  for each row execute function public.log_cleaning_config();

drop trigger if exists trg_log_cleaning_cycles on public.cleaning_cycles;
create trigger trg_log_cleaning_cycles after insert or update or delete on public.cleaning_cycles
  for each row execute function public.log_cleaning_config();

select (select count(*) from public.cleaning_cycles) as cycles,
       (select count(*) from public.cleaning_config_log) as log_rows;
