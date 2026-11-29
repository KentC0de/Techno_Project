-- Lets every signed-in worker READ the schedule data the mobile app needs.
-- Run this ONLY if docs/worker_visibility_check.sql query 3 showed 0 rows for a table
-- that really has rows (that means row-level security is hiding the tasks from workers).
-- It adds read-only policies. It does not let workers change schedules or equipment.
-- Existing policies are left alone; policies on the same table combine with OR.

do $$
declare t text;
begin
  foreach t in array array['schedule_rules','equipment','groups','categories',
                           'worker_groups','worker_group_members']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('drop policy if exists %I on public.%I', t || '_authenticated_read', t);
      execute format('create policy %I on public.%I for select to authenticated using (true)',
                     t || '_authenticated_read', t);
    end if;
  end loop;
end $$;
