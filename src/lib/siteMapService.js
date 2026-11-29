import { supabase } from './supabase';

export const AREAS = ['Area 1', 'Area 2', 'Area 3'];

export const ACTIVITIES = [
  { value: 'module', label: 'Module Cleaning', short: 'Module' },
  { value: 'pathway', label: 'Pathway / Grass Cutting', short: 'Pathway' },
  { value: 'undertable', label: 'Under-table Cleaning', short: 'Under-table' },
];

export function activityLabel(value) {
  return ACTIVITIES.find((a) => a.value === value)?.label || value;
}

// 42P01 = table missing, 42703 = column missing, 42883 = function missing
export function isSiteMapSetupError(error) {
  return Boolean(error && ['42P01', '42703', '42883', 'PGRST205'].includes(error.code));
}

export async function fetchSiteMapCells() {
  const run = (cols) =>
    supabase.from('site_map_cells').select(cols).order('area').order('row_no').order('col_no').range(0, 1999);
  let { data, error } = await run('id, area, row_no, col_no, label, kind, inverter_no');
  if (error && error.code === '42703') {
    // inverter_no column not added yet: load without it
    ({ data, error } = await run('id, area, row_no, col_no, label, kind'));
  }
  if (error) throw error;
  return data || [];
}

// Maintenance tasks that clean / cut an area ("PV Module Cleaning - Area 1", "Grass Cutting - Area 2").
// An area counts as done when one of its tasks was approved by the admin (status 'done') inside the window.
const ACTIVITY_GROUP_PATTERN = { module: '%Module Cleaning%', pathway: '%Grass%' };

export async function fetchApprovedAreaTasks({ activity, start, end }) {
  const pattern = ACTIVITY_GROUP_PATTERN[activity];
  if (!pattern || !start || !end) return {};
  const g = await supabase.from('groups').select('id').ilike('name', pattern);
  if (g.error) throw g.error;
  const groupIds = (g.data || []).map((x) => x.id);
  if (!groupIds.length) return {};
  const eq = await supabase.from('equipment').select('id, area').in('group_id', groupIds).not('area', 'is', null);
  if (eq.error) throw eq.error;
  const areaByEquipment = Object.fromEntries((eq.data || []).map((e) => [e.id, e.area]));
  const equipmentIds = Object.keys(areaByEquipment);
  if (!equipmentIds.length) return {};
  const rules = await supabase.from('schedule_rules').select('id, equipment_id').in('equipment_id', equipmentIds);
  if (rules.error) throw rules.error;
  const areaByRule = Object.fromEntries((rules.data || []).map((r) => [r.id, areaByEquipment[r.equipment_id]]));
  const ruleIds = Object.keys(areaByRule);
  if (!ruleIds.length) return {};
  const logs = await supabase
    .from('task_logs')
    .select('rule_id, due_date')
    .in('rule_id', ruleIds)
    .eq('status', 'done')
    .gte('due_date', start)
    .lte('due_date', end)
    .limit(5000);
  if (logs.error) throw logs.error;
  const out = {};
  (logs.data || []).forEach((l) => {
    const a = areaByRule[l.rule_id];
    if (!a) return;
    const cur = out[a] || { count: 0, last: l.due_date };
    out[a] = { count: cur.count + 1, last: l.due_date > cur.last ? l.due_date : cur.last };
  });
  return out;
}

export async function fetchCleaningTargets() {
  const { data, error } = await supabase
    .from('cleaning_targets')
    .select('activity, cycles_per_year, rounds_per_cycle, target_per_round, confirmed');
  if (error) throw error;
  return data || [];
}

export async function fetchCleaningRecords({ activity, cycle }) {
  const { data, error } = await supabase
    .from('cleaning_records')
    .select('id, cell_id, activity, cycle, round, remarks, recorded_by, recorded_at')
    .eq('activity', activity)
    .eq('cycle', cycle);
  if (error) throw error;
  return data || [];
}

export async function fetchProfileNames(ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (unique.length === 0) return {};
  const { data, error } = await supabase.from('profiles').select('id, full_name').in('id', unique);
  if (error) throw error;
  return Object.fromEntries((data || []).map((p) => [p.id, p.full_name]));
}

export async function recordCleaning({ cellId, activity, cycle, round = 1, remarks, userId }) {
  const { error } = await supabase.from('cleaning_records').upsert(
    { cell_id: cellId, activity, cycle, round, remarks: remarks || null, recorded_by: userId },
    { onConflict: 'cell_id,activity,cycle,round', ignoreDuplicates: true }
  );
  if (error) throw error;
}

export async function undoCleaning(recordId) {
  const { error } = await supabase.from('cleaning_records').delete().eq('id', recordId);
  if (error) throw error;
}

export async function fetchCleaningCycles() {
  const { data, error } = await supabase
    .from('cleaning_cycles')
    .select('activity, cycle_no, name, start_date, end_date')
    .order('activity')
    .order('cycle_no');
  if (error) throw error;
  return data || [];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Validates and saves the quota + cycle schedule of ONE activity. Throws Error with a friendly message.
export async function saveCleaningConfig({ activity, target, cycles, userId }) {
  const n = Number(target.cycles_per_year);
  const rounds = Number(target.rounds_per_cycle);
  const quota = Number(target.target_per_round);
  if (!Number.isInteger(n) || n < 1 || n > 12) throw new Error('Cycles per year must be 1 to 12.');
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 4) throw new Error('Rounds per cycle must be 1 to 4.');
  if (!Number.isInteger(quota) || quota < 1) throw new Error('Quota per round must be 1 or more.');
  for (const c of cycles) {
    if (c.start_date && !DATE_RE.test(c.start_date)) throw new Error(`Cycle ${c.cycle_no}: use the date format YYYY-MM-DD.`);
    if (c.end_date && !DATE_RE.test(c.end_date)) throw new Error(`Cycle ${c.cycle_no}: use the date format YYYY-MM-DD.`);
    if (c.start_date && c.end_date && c.end_date < c.start_date) throw new Error(`Cycle ${c.cycle_no}: the end date is before the start date.`);
  }

  // never drop cycles or rounds that already have records
  const [cycleCheck, roundCheck] = await Promise.all([
    supabase.from('cleaning_records').select('id', { count: 'exact', head: true }).eq('activity', activity).gt('cycle', n),
    supabase.from('cleaning_records').select('id', { count: 'exact', head: true }).eq('activity', activity).gt('round', rounds),
  ]);
  if (cycleCheck.error) throw cycleCheck.error;
  if (roundCheck.error) throw roundCheck.error;
  if ((cycleCheck.count || 0) > 0) throw new Error('Some cycles above this number already have cleaning records.');
  if ((roundCheck.count || 0) > 0) throw new Error('Some rounds above this number already have cleaning records.');

  const t = await supabase.from('cleaning_targets').upsert(
    { activity, cycles_per_year: n, rounds_per_cycle: rounds, target_per_round: quota, confirmed: Boolean(target.confirmed) },
    { onConflict: 'activity' }
  );
  if (t.error) throw t.error;

  const del = await supabase.from('cleaning_cycles').delete().eq('activity', activity).gt('cycle_no', n);
  if (del.error) throw del.error;

  const rows = cycles
    .filter((c) => c.cycle_no <= n)
    .map((c) => ({
      activity,
      cycle_no: c.cycle_no,
      name: c.name ? c.name.trim() : null,
      start_date: c.start_date || null,
      end_date: c.end_date || null,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    }));
  if (rows.length) {
    const up = await supabase.from('cleaning_cycles').upsert(rows, { onConflict: 'activity,cycle_no' });
    if (up.error) throw up.error;
  }
}
