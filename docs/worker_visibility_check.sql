-- Why can't a mobile worker see the tasks assigned to them?
-- Run these in the Supabase SQL editor. They only read data; nothing is changed.
-- Replace WORKER_EMAIL below with the worker's login email.

-- 1) Is the worker in a group? No row in group_id = the app shows "No group yet".
select p.id, p.full_name, p.role, p.status, m.group_id, g.name as group_name
from auth.users u
join public.profiles p on p.id = u.id
left join public.worker_group_members m on m.user_id = p.id
left join public.worker_groups g on g.id = m.group_id
where u.email = 'WORKER_EMAIL';

-- 2) Which group did the new task go to, and is its equipment hidden?
--    Hidden = equipment is_active false or is_archived true.
select r.id, r.frequency, r.start_date, r.end_date, r.weekday, r.is_archived,
       r.worker_group_id, g.name as group_name,
       e.name as equipment, e.is_active, e.is_archived as equipment_archived
from public.schedule_rules r
left join public.worker_groups g on g.id = r.worker_group_id
left join public.equipment e on e.id = r.equipment_id
order by r.created_at desc
limit 15;

-- 3) What the WORKER can actually read (simulates the worker's login, then rolls back).
--    Put the worker's id (from query 1) in place of WORKER_ID.
--    If a count here is 0 but the table has rows, row-level security blocks workers.
begin;
select set_config('request.jwt.claims', json_build_object('sub', 'WORKER_ID', 'role', 'authenticated')::text, true);
set local role authenticated;
select 'schedule_rules' as tbl, count(*) from public.schedule_rules
union all select 'equipment', count(*) from public.equipment
union all select 'groups', count(*) from public.groups
union all select 'categories', count(*) from public.categories
union all select 'worker_groups', count(*) from public.worker_groups
union all select 'worker_group_members', count(*) from public.worker_group_members;
rollback;

-- 4) Current row-level-security policies on the tables workers need.
select tablename, policyname, cmd, roles, qual
from pg_policies
where schemaname = 'public'
  and tablename in ('schedule_rules','equipment','groups','categories',
                    'worker_groups','worker_group_members','task_logs','archived_occurrences')
order by tablename, policyname;

-- 5) Is realtime on for these tables? (Phones update without a restart when they are listed.)
select tablename from pg_publication_tables
where pubname = 'supabase_realtime'
  and tablename in ('schedule_rules','worker_group_members','worker_groups','task_logs','notifications');
