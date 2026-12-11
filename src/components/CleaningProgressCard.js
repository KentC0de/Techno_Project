import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  ACTIVITIES,
  isSiteMapSetupError,
  fetchSiteMapCells,
  fetchCleaningTargets,
  fetchCleaningCycles,
  fetchCleaningRecords,
  fetchAllCleaningRecords,
  fetchApprovedAreaTasks,
} from '../lib/siteMapService';
import { colors } from '../theme';

const BAR_COLORS = { module: '#2E9B64', pathway: '#2563A6', undertable: '#E8A52B' };

// The cycle that contains today; otherwise the latest one that already started; otherwise Cycle 1.
function pickCurrentCycle(cycles, activity, todayStr) {
  const list = (cycles || []).filter((c) => c.activity === activity);
  const inside = list.find((c) => c.start_date && c.end_date && c.start_date <= todayStr && todayStr <= c.end_date);
  if (inside) return inside;
  const started = list.filter((c) => c.start_date && c.start_date <= todayStr).sort((a, b) => b.cycle_no - a.cycle_no);
  if (started.length) return started[0];
  return list[0] || { activity, cycle_no: 1, start_date: null, end_date: null };
}

function CleaningRow({ activity, label, target, cycleInfo, todayStr, mode, totalPanels }) {
  const cycleNo = cycleInfo.cycle_no;
  const perRound = target?.target_per_round || 0;

  const recordsQ = useQuery({
    queryKey: ['cleaning_records', activity, cycleNo],
    queryFn: () => fetchCleaningRecords({ activity, cycle: cycleNo }),
    staleTime: 30 * 1000,
    retry: false,
  });

  const window = useMemo(() => {
    if (cycleInfo.start_date && cycleInfo.end_date) return { start: cycleInfo.start_date, end: cycleInfo.end_date };
    const y = todayStr.slice(0, 4);
    const m = todayStr.slice(5, 7);
    const last = new Date(Number(y), Number(m), 0).getDate();
    return { start: `${y}-${m}-01`, end: `${y}-${m}-${String(last).padStart(2, '0')}` };
  }, [cycleInfo.start_date, cycleInfo.end_date, todayStr]);

  const approvedQ = useQuery({
    queryKey: ['sitemap_approved_tasks', activity, window.start, window.end],
    queryFn: () => fetchApprovedAreaTasks({ activity, ...window }),
    staleTime: 30 * 1000,
    retry: false,
  });

  // Same rule as the admin site map: a panel counts when it has a cleaning record, or a worker
  // picked it in a task that the admin approved.
  const done = useMemo(() => {
    const ids = new Set();
    (recordsQ.data || []).forEach((r) => ids.add(r.cell_id));
    Object.values(approvedQ.data || {}).forEach((a) => (a.panelIds || []).forEach((id) => ids.add(id)));
    return ids.size;
  }, [recordsQ.data, approvedQ.data]);

  // Overall: every panel ever cleaned for this activity (any cycle), out of all panels on the site
  const allRecordsQ = useQuery({
    queryKey: ['cleaning_records_all', activity],
    queryFn: () => fetchAllCleaningRecords({ activity }),
    enabled: mode === 'overall',
    staleTime: 60 * 1000,
    retry: false,
  });
  const allApprovedQ = useQuery({
    queryKey: ['sitemap_approved_tasks', activity, 'all', todayStr],
    queryFn: () => fetchApprovedAreaTasks({ activity, start: '2000-01-01', end: todayStr }),
    enabled: mode === 'overall',
    staleTime: 60 * 1000,
    retry: false,
  });
  const overallDone = useMemo(() => {
    const ids = new Set();
    (allRecordsQ.data || []).forEach((r) => ids.add(r.cell_id));
    Object.values(allApprovedQ.data || {}).forEach((a) => (a.panelIds || []).forEach((id) => ids.add(id)));
    return ids.size;
  }, [allRecordsQ.data, allApprovedQ.data]);

  const isOverall = mode === 'overall';
  const shown = isOverall ? overallDone : Math.min(done, perRound || done);
  const denom = isOverall ? totalPanels : perRound;
  const pct = denom > 0 ? Math.min(100, Math.round((shown / denom) * 100)) : 0;

  return (
    <View style={styles.row}>
      <View style={styles.rowTop}>
        <Text style={styles.rowName} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.rowCount}>
          {shown}/{denom} panels
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%`, backgroundColor: BAR_COLORS[activity] || colors.primary }]} />
      </View>
      <Text style={styles.rowSub}>{isOverall ? `${pct}% of all panels` : `Cycle ${cycleNo}`}</Text>
    </View>
  );
}

// Home: cleaning activity, one bar for each activity. Switch between the current cycle and the overall total.
export default function CleaningProgressCard({ todayStr }) {
  const targetsQ = useQuery({ queryKey: ['cleaning_targets'], queryFn: fetchCleaningTargets, staleTime: 10 * 60 * 1000, retry: false });
  const cyclesQ = useQuery({ queryKey: ['cleaning_cycles'], queryFn: fetchCleaningCycles, staleTime: 5 * 60 * 1000, retry: false });
  const cellsQ = useQuery({ queryKey: ['site_map_cells'], queryFn: fetchSiteMapCells, staleTime: 10 * 60 * 1000, retry: false });
  const [mode, setMode] = useState('cycle');
  // Total panels on the site: the table cells of the site map (all cells if none are marked as tables)
  const totalPanels = useMemo(() => {
    const cells = cellsQ.data || [];
    const tables = cells.filter((c) => c.kind === 'table').length;
    return tables || cells.length;
  }, [cellsQ.data]);

  if (isSiteMapSetupError(targetsQ.error)) return null;
  const targets = targetsQ.data || [];
  if (targets.length === 0) return null;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Cleaning activity</Text>
          <Text style={styles.cardSub}>
            {mode === 'overall' ? `Overall \u2022 ${totalPanels} panels on site` : 'Current cycle'}
          </Text>
        </View>
        <View style={styles.toggle}>
          {[
            { key: 'cycle', label: 'Cycle' },
            { key: 'overall', label: 'Overall' },
          ].map((o) => {
            const on = mode === o.key;
            return (
              <TouchableOpacity
                key={o.key}
                style={[styles.toggleBtn, on && styles.toggleBtnOn]}
                onPress={() => setMode(o.key)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.toggleText, on && styles.toggleTextOn]}>{o.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
      <View style={styles.list}>
        {ACTIVITIES.map((a) => {
          const target = targets.find((t) => t.activity === a.value);
          if (!target) return null;
          return (
            <CleaningRow
              key={a.value}
              activity={a.value}
              label={a.short}
              target={target}
              cycleInfo={pickCurrentCycle(cyclesQ.data, a.value, todayStr)}
              todayStr={todayStr}
              mode={mode}
              totalPanels={totalPanels}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 14 },
  title: { fontSize: 16, fontWeight: '800', color: colors.dark },
  cardSub: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  toggle: { flexDirection: 'row', backgroundColor: '#EEF3F9', borderRadius: 12, padding: 3 },
  toggleBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 9 },
  toggleBtnOn: { backgroundColor: '#142D4E' },
  toggleText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  toggleTextOn: { color: '#FFFFFF' },
  list: { gap: 16 },
  row: { gap: 4 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  rowName: { fontSize: 13, fontWeight: '700', color: colors.dark, flexShrink: 1 },
  rowCount: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  track: { height: 16, borderRadius: 8, backgroundColor: '#EEF3F9', overflow: 'hidden' },
  fill: { height: 16, borderRadius: 8 },
  rowSub: { fontSize: 10, color: colors.textSecondary },
});
