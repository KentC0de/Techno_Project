import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Header from '../../components/Header';
import PageContainer from '../../components/PageContainer';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/feedback';
import CleaningConfigModal from '../../components/CleaningConfigModal';
import FilterButton from '../../components/FilterButton';
import {
  AREAS,
  ACTIVITIES,
  activityLabel,
  isSiteMapSetupError,
  fetchSiteMapCells,
  fetchCleaningTargets,
  fetchCleaningRecords,
  fetchAllCleaningRecords,
  fetchProfileNames,
  fetchCleaningCycles,
  fetchApprovedAreaTasks,
  saveCleaningConfig,
} from '../../lib/siteMapService';
import { colors } from '../../theme';

const CELL_W = 62;
const CELL_H = 28;
const ROW_LABEL_W = 30;
const EXCEL_ORDER = ['Area 3', 'Area 2', 'Area 1']; // same left-to-right order as the Excel tracker
const FILTER_DEFAULTS = { area: 'all', activity: 'module', cycle: 1, round: 1 };

function Panel({ title, subtitle, children }) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}>{title}</Text>
        {subtitle ? <Text style={styles.panelSubtitle}>{subtitle}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function ProgressRow({ label, done, total }) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <View style={styles.progressRow}>
      <View style={styles.progressTop}>
        <Text style={styles.progressLabel}>{label}</Text>
        <Text style={styles.progressValue}>
          {done} / {total} <Text style={styles.progressPct}>{pct}%</Text>
        </Text>
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

function MapCell({ cell, done, selected, dim, onPress }) {
  return (
    <TouchableOpacity
      style={[styles.cell, done && styles.cellDone, selected && styles.cellSelected, dim && styles.cellDim]}
      onPress={onPress}
      accessibilityLabel={`${cell.area} ${cell.label}${done ? ', completed' : ', pending'}`}
      activeOpacity={0.8}
    >
      <Text style={[styles.cellText, done && styles.cellTextDone]} numberOfLines={1}>{cell.label}</Text>
    </TouchableOpacity>
  );
}

export default function SiteMapScreen() {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [area, setArea] = useState('all');
  const [activity, setActivity] = useState('module');
  const [cycle, setCycle] = useState(1);
  const [round, setRound] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [exporting, setExporting] = useState(false);

  const cellsQ = useQuery({ queryKey: ['site_map_cells'], queryFn: fetchSiteMapCells, staleTime: 10 * 60 * 1000 });
  const targetsQ = useQuery({ queryKey: ['cleaning_targets'], queryFn: fetchCleaningTargets, staleTime: 10 * 60 * 1000 });
  const cyclesQ = useQuery({ queryKey: ['cleaning_cycles'], queryFn: fetchCleaningCycles, staleTime: 5 * 60 * 1000, retry: false });
  const recordsQ = useQuery({
    queryKey: ['cleaning_records', activity, cycle],
    queryFn: () => fetchCleaningRecords({ activity, cycle }),
  });

  // Every record of this activity (all cycles and rounds) for the overall progress
  const allRecordsQ = useQuery({
    queryKey: ['cleaning_records', 'all', activity],
    queryFn: () => fetchAllCleaningRecords({ activity }),
    staleTime: 30 * 1000,
    retry: false,
  });

  const cells = useMemo(() => cellsQ.data || [], [cellsQ.data]);
  const records = useMemo(() => recordsQ.data || [], [recordsQ.data]);
  const target = (targetsQ.data || []).find((t) => t.activity === activity);
  const rounds = target?.rounds_per_cycle || 1;
  const cycles = target?.cycles_per_year || 1;
  const cycleInfo = (cyclesQ.data || []).find((c) => c.activity === activity && c.cycle_no === cycle);
  const perRound = target?.target_per_round || 0;

  // Window used to look for approved maintenance tasks: the cycle dates when set, otherwise this month
  const approvedWindow = useMemo(() => {
    if (cycleInfo?.start_date && cycleInfo?.end_date) return { start: cycleInfo.start_date, end: cycleInfo.end_date };
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(lastDay)}` };
  }, [cycleInfo?.start_date, cycleInfo?.end_date]);
  const approvedQ = useQuery({
    queryKey: ['sitemap_approved_tasks', activity, approvedWindow.start, approvedWindow.end],
    queryFn: () => fetchApprovedAreaTasks({ activity, ...approvedWindow }),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 30 * 1000,
    retry: false,
  });
  const approvedByArea = approvedQ.data || {};
  const activeRound = Math.min(round, rounds);

  const cellById = useMemo(() => Object.fromEntries(cells.map((c) => [c.id, c])), [cells]);
  const recordByCell = useMemo(() => {
    const map = {};
    records.filter((r) => r.round === activeRound).forEach((r) => { map[r.cell_id] = r; });
    return map;
  }, [records, activeRound]);

  const namesQ = useQuery({
    queryKey: ['cleaning_names', records.map((r) => r.recorded_by).sort().join(',')],
    queryFn: () => fetchProfileNames(records.map((r) => r.recorded_by)),
    enabled: records.length > 0,
  });

  const blocks = useMemo(() => {
    const areaList = area === 'all' ? EXCEL_ORDER : [area];
    return areaList.map((a) => {
      const byRow = {};
      cells.filter((c) => c.area === a).forEach((c) => {
        (byRow[c.row_no] = byRow[c.row_no] || []).push(c);
      });
      const minCol = Math.min(...cells.filter((c) => c.area === a).map((c) => c.col_no), 99);
      const rows = Object.keys(byRow).map(Number).sort((x, y) => x - y).map((rowNo) => {
        const list = byRow[rowNo].sort((x, y) => x.col_no - y.col_no);
        const out = [];
        let col = minCol;
        list.forEach((c) => {
          while (col < c.col_no) { out.push({ gap: true, key: `${rowNo}-gap-${col}` }); col += 1; }
          out.push(c);
          col = c.col_no + 1;
        });
        return { rowNo, items: out };
      });
      return { area: a, rows };
    });
  }, [cells, area]);
  const hasCells = blocks.some((b) => b.rows.length > 0);

  // A panel is green only when it has a record, or an approved task's worker picked that exact panel
  const isCellDone = (c) => {
    if (recordByCell[c.id]) return true;
    const ap = approvedByArea[c.area];
    return Boolean(ap && ap.panelIds.includes(c.id));
  };
  const perArea = AREAS.map((a) => ({
    area: a,
    done: cells.filter((c) => c.area === a && isCellDone(c)).length,
  }));
  const totalDone = perArea.reduce((sum, a) => sum + a.done, 0);

  // Overall: distinct panels cleaned in any cycle or round (plus panels picked in the approved tasks shown now)
  const overallDoneIds = useMemo(() => {
    const ids = new Set((allRecordsQ.data || []).map((r) => r.cell_id));
    Object.values(approvedByArea).forEach((a) => (a.panelIds || []).forEach((id) => ids.add(id)));
    return ids;
  }, [allRecordsQ.data, approvedByArea]);
  const overallDone = cells.filter((c) => overallDoneIds.has(c.id)).length;
  const overallTotal = cells.length;

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const [allRecords, mod] = await Promise.all([
        fetchAllCleaningRecords(),
        import('../../utils/exportSiteMap.web'),
      ]);
      const names = await fetchProfileNames(allRecords.map((r) => r.recorded_by));

      // Approved-task panels for EVERY activity sheet, same rule as the screen:
      // the cycle dates when set, otherwise the current month. { [activity]: { [cell_id]: 'YYYY-MM-DD' } }
      const pad = (n) => String(n).padStart(2, '0');
      const now = new Date();
      const monthWindow = {
        start: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`,
        end: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())}`,
      };
      const approvedByActivity = {};
      await Promise.all(ACTIVITIES.map(async (a) => {
        let byArea;
        if (a.value === activity) {
          byArea = approvedByArea; // already loaded for this screen
        } else {
          const cyc = Math.max(1, ...allRecords.filter((r) => r.activity === a.value).map((r) => r.cycle || 1));
          const info = (cyclesQ.data || []).find((c) => c.activity === a.value && c.cycle_no === cyc);
          const win = info?.start_date && info?.end_date ? { start: info.start_date, end: info.end_date } : monthWindow;
          try {
            byArea = await fetchApprovedAreaTasks({ activity: a.value, ...win });
          } catch (e) {
            byArea = {};
          }
        }
        const map = {};
        Object.values(byArea || {}).forEach((ar) => {
          (ar.panelIds || []).forEach((id) => { map[id] = (ar.panelDates && ar.panelDates[id]) || null; });
        });
        approvedByActivity[a.value] = map;
      }));

      await mod.exportSiteMapToExcel({
        cells,
        records: allRecords,
        targets: targetsQ.data || [],
        names,
        extraDone: { [activity]: [...overallDoneIds] },
        activity,
        cycle,
        approvedPanelIds: [...new Set(Object.values(approvedByArea).flatMap((a) => a.panelIds || []))],
        approvedByActivity,
      });
      toast.success('Excel file downloaded');
    } catch (err) {
      toast.error(err?.message || 'Could not export the Site Map.');
    } finally {
      setExporting(false);
    }
  };
  const selected = selectedId ? cellById[selectedId] : null;
  const selectedRecord = selected ? recordByCell[selected.id] : null;

  const filterValue = useMemo(
    () => ({ area, activity, cycle, round: activeRound }),
    [area, activity, cycle, activeRound]
  );

  const filterSections = useMemo(() => {
    const sections = [
      {
        key: 'area',
        label: 'Area',
        type: 'single',
        options: [{ value: 'all', label: 'All Areas' }, ...AREAS.map((a) => ({ value: a, label: a }))],
      },
      {
        key: 'activity',
        label: 'Cleaning activity',
        type: 'single',
        options: ACTIVITIES.map((a) => ({ value: a.value, label: a.label })),
      },
      {
        key: 'cycle',
        label: 'Cleaning cycle',
        type: 'single',
        options: Array.from({ length: cycles }, (_, i) => ({ value: i + 1, label: `Cycle ${i + 1}` })),
      },
    ];
    if (rounds > 1) {
      sections.push({
        key: 'round',
        label: 'Round',
        type: 'single',
        options: Array.from({ length: rounds }, (_, i) => ({ value: i + 1, label: `Round ${i + 1}` })),
      });
    }
    return sections;
  }, [cycles, rounds]);

  const handleFiltersChange = (next) => {
    const activityChanged = next.activity !== activity;
    setArea(next.area);
    setActivity(next.activity);
    setCycle(activityChanged ? 1 : Number(next.cycle) || 1);
    setRound(activityChanged ? 1 : Number(next.round) || 1);
    setSelectedId(null);
  };

  const query = search.trim().toLowerCase();
  const matchCount = useMemo(() => {
    const inArea = cells.filter((c) => area === 'all' || c.area === area);
    return query ? inArea.filter((c) => String(c.label).toLowerCase().includes(query)).length : inArea.length;
  }, [cells, area, query]);

  const handleSaveConfig = async ({ activity: act, target: t, cycles: cyc }) => {
    setSaving(true);
    setSaveError('');
    try {
      await saveCleaningConfig({ activity: act, target: t, cycles: cyc, userId: user?.id });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cleaning_targets'] }),
        queryClient.invalidateQueries({ queryKey: ['cleaning_cycles'] }),
        queryClient.invalidateQueries({ queryKey: ['cleaning_records'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard_cleaning'] }),
      ]);
      toast.success('Cleaning settings saved');
    } catch (err) {
      setSaveError(err?.message || 'Could not save the settings.');
    } finally {
      setSaving(false);
    }
  };

  const setupNeeded = isSiteMapSetupError(cellsQ.error) || isSiteMapSetupError(targetsQ.error);

  return (
    <View style={styles.screen}>
      <Header title="Site Map" subtitle="Cleaning tracker per area" />
      <PageContainer>
        {setupNeeded ? (
          <Panel title="Setup needed">
            <Text style={styles.note}>Run docs/site_map.sql in Supabase, then reload.</Text>
          </Panel>
        ) : (
          <>
            <View style={styles.toolbarCard}>
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={16} color={colors.textMuted} />
                <TextInput
                  style={styles.searchInput}
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search panel, e.g. A1-012"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="characters"
                />
                {search ? (
                  <TouchableOpacity onPress={() => setSearch('')} accessibilityLabel="Clear search">
                    <Ionicons name="close-circle" size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>

              <FilterButton
                sections={filterSections}
                value={filterValue}
                defaults={FILTER_DEFAULTS}
                onChange={handleFiltersChange}
                resultCount={matchCount}
                resultLabel="panels"
              />

              <TouchableOpacity
                style={styles.configBtn}
                onPress={() => { setSaveError(''); setConfigOpen(true); }}
                accessibilityLabel="Cleaning cycle settings"
              >
                <Ionicons name="settings-outline" size={18} color={colors.primary} />
                <Text style={styles.configBtnText}>Cycle settings</Text>
              </TouchableOpacity>

              {Platform.OS === 'web' ? (
                <TouchableOpacity
                  style={[styles.configBtn, exporting && { opacity: 0.6 }]}
                  onPress={handleExport}
                  disabled={exporting}
                  accessibilityLabel="Export Site Map to Excel"
                >
                  {exporting ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons name="download-outline" size={18} color={colors.primary} />
                  )}
                  <Text style={styles.configBtnText}>{exporting ? 'Exporting...' : 'Export Excel'}</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.columns}>
              <View style={styles.mainCol}>
                <Panel title={`${area === 'all' ? 'All Areas' : area} · ${activityLabel(activity)}`} subtitle={`Cycle ${cycle}${cycleInfo?.name ? ` (${cycleInfo.name})` : ''}${rounds > 1 ? ` · Round ${activeRound}` : ''}`}>
                  {cellsQ.isLoading || recordsQ.isLoading ? (
                    <ActivityIndicator style={styles.loader} color={colors.primary} />
                  ) : !hasCells ? (
                    <View style={styles.empty}>
                      <Ionicons name="map-outline" size={32} color={colors.textMuted} />
                      <Text style={styles.emptyTitle}>No layout loaded yet</Text>
                      <Text style={styles.note}>Run docs/site_map_seed.sql in Supabase.</Text>
                    </View>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator>
                      <ScrollView nestedScrollEnabled style={styles.gridScroll}>
                        <View style={styles.blocksRow}>
                          {blocks.map((blk) => (
                            <View key={blk.area} style={styles.block}>
                              <View style={styles.blockTitleRow}>
                                <Text style={styles.blockTitle}>{blk.area.toUpperCase()}</Text>
                                {approvedByArea[blk.area] ? (
                                  <View style={styles.approvedPill}>
                                    <Text style={styles.approvedPillText}>Task approved</Text>
                                  </View>
                                ) : null}
                              </View>
                              {blk.rows.map((row) => (
                                <View key={row.rowNo} style={styles.gridRow}>
                                  <Text style={styles.rowNo}>{row.rowNo}</Text>
                                  {row.items.map((c) =>
                                    c.gap ? (
                                      <View key={c.key} style={styles.gap} />
                                    ) : (
                                      <MapCell key={c.id} cell={c} done={isCellDone(c)} selected={c.id === selectedId} dim={Boolean(query) && !String(c.label).toLowerCase().includes(query)} onPress={() => setSelectedId(c.id)} />
                                    )
                                  )}
                                </View>
                              ))}
                            </View>
                          ))}
                        </View>
                      </ScrollView>
                    </ScrollView>
                  )}
                  <View style={styles.legend}>
                    <View style={[styles.legendDot, styles.cellDone]} /><Text style={styles.legendText}>Completed</Text>
                    <View style={[styles.legendDot, styles.legendPending]} /><Text style={styles.legendText}>Pending</Text>
                  </View>
                </Panel>
              </View>

              <View style={styles.sideCol}>
                <Panel title="Progress" subtitle={target?.confirmed ? 'Quota confirmed' : 'Preliminary quota'}>
                  <View style={styles.panelBody}>
                    <ProgressRow label={`Overall · ${activityLabel(activity)} (all cycles)`} done={overallDone} total={overallTotal} />
                    <ProgressRow label={`Cycle ${cycle}${rounds > 1 ? ` · Round ${activeRound}` : ""}`} done={totalDone} total={perRound} />
                    {cycleInfo?.start_date || cycleInfo?.end_date ? (
                      <Text style={styles.areaLine}>Schedule: {cycleInfo.start_date || '?'} to {cycleInfo.end_date || '?'}</Text>
                    ) : null}
                    <Text style={styles.areaLine}>
                      Approved tasks counted from {approvedWindow.start} to {approvedWindow.end}
                    </Text>
                  </View>
                </Panel>
                <Panel title={selected ? selected.label : 'Location'}>
                  <View style={styles.panelBody}>
                    {!selected ? (
                      <Text style={styles.note}>Select a panel to see its record.</Text>
                    ) : (
                      <>
                        <Text style={styles.detailLine}>{selected.area} · Row {selected.row_no}{selected.inverter_no ? ` · Inverter ${selected.inverter_no}` : ''}</Text>
                        <Text style={styles.detailLine}>{activityLabel(activity)}</Text>
                        {!selectedRecord && isCellDone(selected) ? (
                          <>
                            <Text style={styles.statusDone}>Completed (task approved)</Text>
                            <Text style={styles.detailLine}>
                              {approvedByArea[selected.area].count} approved task{approvedByArea[selected.area].count === 1 ? '' : 's'} for {selected.area}, latest {approvedByArea[selected.area].last}. Dates: {approvedByArea[selected.area].dates.slice(-6).join(', ')}
                            </Text>
                            {approvedByArea[selected.area].unpicked > 0 ? (
                              <Text style={styles.detailLine}>
                                {approvedByArea[selected.area].unpicked} approved task{approvedByArea[selected.area].unpicked === 1 ? '' : 's'} had no panels picked, so no panel is colored for {approvedByArea[selected.area].unpicked === 1 ? 'it' : 'them'}.
                              </Text>
                            ) : null}
                          </>
                        ) : null}
                        {selectedRecord ? (
                          <>
                            <Text style={styles.statusDone}>Completed</Text>
                            <Text style={styles.detailLine}>
                              Recorded by {namesQ.data?.[selectedRecord.recorded_by] || 'Worker'} · {new Date(selectedRecord.recorded_at).toLocaleString()}
                            </Text>
                            {selectedRecord.remarks ? <Text style={styles.detailLine}>Remarks: {selectedRecord.remarks}</Text> : null}
                          </>
                        ) : isCellDone(selected) ? null : (
                          <Text style={styles.statusPending}>Pending</Text>
                        )}
                        {activity === 'pathway' ? (
                          <Text style={styles.hint}>Panel is a reference only. It is not marked cleaned.</Text>
                        ) : null}
                      </>
                    )}
                  </View>
                </Panel>
              </View>
            </View>
          </>
        )}
      </PageContainer>
      <CleaningConfigModal
        visible={configOpen}
        onClose={() => setConfigOpen(false)}
        targets={targetsQ.data || []}
        cycles={cyclesQ.data || []}
        onSave={handleSaveConfig}
        saving={saving}
        error={saveError}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F5F7FA' },
  toolbarCard: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: 14, backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.border, marginBottom: 16, zIndex: 20 },
  searchBox: { flex: 1, minWidth: 220, height: 40, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, gap: 8 },
  searchInput: { flex: 1, fontSize: 13, color: colors.dark },
  cellDim: { opacity: 0.25 },
  configBtn: { flexDirection: 'row', alignItems: 'center', minHeight: 38, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: colors.primary },
  configBtnText: { fontSize: 13, fontWeight: '600', color: colors.primary, marginLeft: 6 },
  statusDone: { fontSize: 13, fontWeight: '700', color: '#166534', marginBottom: 6 },
  statusPending: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  columns: { flexDirection: 'row', flexWrap: 'wrap' },
  mainCol: { flexGrow: 1, flexShrink: 1, flexBasis: 640, minWidth: 320, marginRight: 16, marginBottom: 16 },
  sideCol: { width: 264, maxWidth: '100%', flexGrow: 0, flexShrink: 0 },
  panel: { backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.border, marginBottom: 16, overflow: 'hidden' },
  panelHeader: { paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  panelTitle: { fontSize: 15, fontWeight: '600', color: '#202B3C' },
  panelSubtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  panelBody: { padding: 14 },
  loader: { margin: 32 },
  empty: { alignItems: 'center', padding: 40 },
  emptyTitle: { fontSize: 15, fontWeight: '600', color: colors.dark, marginTop: 8 },
  note: { fontSize: 14, color: colors.textSecondary, padding: 4 },
  hint: { fontSize: 13, color: '#92400E', backgroundColor: colors.warningLight, borderRadius: 8, padding: 10, marginTop: 8 },
  gridScroll: { maxHeight: 720, padding: 12 },
  blocksRow: { flexDirection: 'row', alignItems: 'flex-start' },
  block: { marginRight: 32 },
  blockTitleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, marginLeft: ROW_LABEL_W },
  blockTitle: { fontSize: 12, fontWeight: '700', color: colors.dark, letterSpacing: 0.8 },
  approvedPill: { marginLeft: 10, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: '#BBF7D0', borderWidth: 1, borderColor: '#4ADE80' },
  approvedPillText: { fontSize: 10, fontWeight: '700', color: '#14532D' },
  rowNo: { width: ROW_LABEL_W, fontSize: 11, color: colors.textMuted, textAlign: 'right', paddingRight: 6 },
  gridRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  gap: { width: CELL_W + 2, height: CELL_H },
  cell: { width: CELL_W, height: CELL_H, marginRight: 2, borderRadius: 4, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  cellDone: { backgroundColor: '#BBF7D0', borderColor: '#4ADE80' },
  cellSelected: { borderColor: colors.dark, borderWidth: 2 },
  cellText: { fontSize: 11, color: colors.textSecondary, fontWeight: '500' },
  cellTextDone: { color: '#14532D', fontWeight: '700' },
  labelCell: { width: CELL_W, height: CELL_H, marginRight: 4, justifyContent: 'center', alignItems: 'center' },
  labelCellText: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  legend: { flexDirection: 'row', alignItems: 'center', padding: 14, borderTopWidth: 1, borderTopColor: colors.borderLight },
  legendDot: { width: 14, height: 14, borderRadius: 4, borderWidth: 1, marginRight: 6 },
  legendPending: { backgroundColor: colors.white, borderColor: colors.border },
  legendText: { fontSize: 12, color: colors.textSecondary, marginRight: 16 },
  progressRow: { marginBottom: 10 },
  progressTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  progressLabel: { fontSize: 13, fontWeight: '500', color: colors.dark, flex: 1 },
  progressValue: { fontSize: 13, color: colors.textSecondary },
  progressPct: { fontWeight: '700', color: colors.dark },
  progressTrack: { height: 7, borderRadius: 4, backgroundColor: colors.borderLight, overflow: 'hidden' },
  progressFill: { height: 7, borderRadius: 4, backgroundColor: '#16A34A' },
  areaLine: { fontSize: 12, color: colors.textSecondary, marginTop: 3 },
  detailLine: { fontSize: 13, color: colors.textSecondary, marginBottom: 5 },
});
