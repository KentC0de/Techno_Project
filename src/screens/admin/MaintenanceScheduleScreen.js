import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Modal,
  TextInput,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchScheduleRules,
  fetchCategories,
  fetchGroups,
  fetchEquipment,
  fetchTaskLogs,
  fetchTaskLogById,
  updateScheduleRule,
  deleteScheduleRule,
  countRuleTaskLogs,
} from '../../lib/dataService';
import {
  formatDate,
  parseDate,
  addDays,
  getMonthRange,
  getWorkWeekNumber,
  getIsoWeekday,
  expandRuleDueDates,
} from '../../utils/schedule';
import { getTaskState } from '../../utils/taskStatus';
import { supabase, isConfigured } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useSystemFilter } from '../../context/SystemFilterContext';
import Header from '../../components/Header';
import PageContainer from '../../components/PageContainer';
import FrequencyBadge from '../../components/FrequencyBadge';
import TaskStatusChip from '../../components/TaskStatusChip';
import ExportScheduleModal from '../../components/ExportScheduleModal';
import TaskFormModal from '../../components/TaskFormModal';
import WorkerGroupSelect from '../../components/WorkerGroupSelect';
import FilterButton from '../../components/FilterButton';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import { useAction } from '../../hooks/useAction';
import { useToast } from '../../components/feedback';
import { mapError } from '../../utils/errorMessages';
import { a11yRole } from '../../utils/a11y';
import { colors } from '../../theme';

const FREQ_ORDER = ['d', 'w', 'M', 'Q', 'SA'];
const WEEKDAY_LETTERS = ['M', 'T', 'W', 'TH', 'F', 'S', 'SN'];
const DAY_W = 48;
const LEFT_ITEM_W = 56;
const LEFT_NAME_W = 230;
const ROW_H = 38;
const CAT_H = 36;
const HEAD_WEEK_H = 30;
const HEAD_DAY_H = 46;

const DEFAULT_FILTERS = { group: 'all', freq: 'all' };

function sortFreqs(set) {
  return FREQ_ORDER.filter((f) => set.has(f));
}

const DONE_GREEN = '#2E9B64';

// Frequency chips: soft tinted background, deep text of the same hue
const FREQ_CHIP = {
  d: { bg: '#E0F2FE', text: '#0369A1', border: '#BAE6FD' },
  w: { bg: '#E0E7FF', text: '#3730A3', border: '#C7D2FE' },
  M: { bg: '#F3E8FF', text: '#7E22CE', border: '#E9D5FF' },
  Q: { bg: '#FFEDD5', text: '#C2410C', border: '#FED7AA' },
  SA: { bg: '#FCE7F3', text: '#BE185D', border: '#FBCFE8' },
};

// Cell states: neutral tile when planned, then done / issue / overdue
const TILE = {
  planned: { bg: '#FFFFFF', border: '#DDE3EA' },
  done: { bg: DONE_GREEN, border: '#1F7A4D', text: '#FFFFFF' },
  issue: { bg: '#FEF3C7', border: '#F2B84B', text: '#92400E' },
  overdue: { bg: '#FEE2E2', border: '#F4A3A3', text: '#B91C1C' },
};

function monthWeeks(anyDateStr) {
  const m = getMonthRange(anyDateStr);
  const first = parseDate(m.start);
  const last = parseDate(m.end);
  const monday = addDays(first, -(getIsoWeekday(first) - 1));
  const sunday = addDays(last, 7 - getIsoWeekday(last));
  const todayStr = formatDate(new Date());
  const weeks = [];
  let cur = monday;
  while (cur <= sunday) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(cur, i);
      const ds = formatDate(d);
      days.push({
        date: ds,
        dayNum: d.getDate(),
        letter: WEEKDAY_LETTERS[i],
        inMonth: ds >= m.start && ds <= m.end,
        isToday: ds === todayStr,
        isWeekend: i >= 5,
      });
    }
    weeks.push({ no: getWorkWeekNumber(formatDate(cur)), days });
    cur = addDays(cur, 7);
  }
  return { weeks, month: m };
}

export default function MaintenanceScheduleScreen({ navigation, route }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const queryClient = useQueryClient();
  const runAction = useAction();
  const toast = useToast();
  const { selectedSystem, setSelectedSystem } = useSystemFilter();
  const { width: winW } = useWindowDimensions();
  const compact = winW < 700;
  const itemW = compact ? 38 : LEFT_ITEM_W;
  const nameW = compact ? 150 : LEFT_NAME_W;

  const [anchorDate, setAnchorDate] = useState(formatDate(new Date()));
  const [searchQuery, setSearchQuery] = useState('');
  const [localFilters, setLocalFilters] = useState(DEFAULT_FILTERS);
  const [collapsedCats, setCollapsedCats] = useState({});
  const [expandedGroups, setExpandedGroups] = useState({});
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [addTaskModalVisible, setAddTaskModalVisible] = useState(false);
  const [cellDetail, setCellDetail] = useState(null); // { title, date, entries: [] }

  // Edit rule modal state
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [editFreq, setEditFreq] = useState('d');
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editWeekday, setEditWeekday] = useState(1);
  const [editNotes, setEditNotes] = useState('');
  const [editGroupId, setEditGroupId] = useState(null);
  const [modalSaving, setModalSaving] = useState(false);

  const filters = useMemo(
    () => ({ ...localFilters, system: selectedSystem || 'ALL' }),
    [localFilters, selectedSystem]
  );

  const handleFiltersChange = useCallback(
    (updater) => {
      const next = typeof updater === 'function' ? updater(filters) : updater;
      if (next.system !== undefined && next.system !== (selectedSystem || 'ALL')) {
        setSelectedSystem(next.system);
      }
      setLocalFilters((prev) => ({
        group: next.group !== undefined ? next.group : prev.group,
        freq: next.freq !== undefined ? next.freq : prev.freq,
      }));
    },
    [filters, selectedSystem, setSelectedSystem]
  );

  // ---- Route params (deep links) ----
  useEffect(() => {
    const p = route?.params;
    if (!p) return;
    // Old links to the reports view now live on their own screen.
    if (p.view === 'reports') {
      try {
        const names = navigation?.getState?.()?.routeNames || [];
        if (names.includes('DailyReports')) {
          navigation.replace('DailyReports', {
            reportGroupId: p.reportGroupId || null,
            reportDate: p.reportDate || null,
            reportId: p.reportId || null,
          });
        }
      } catch (_) {}
      return;
    }
    if (p.openAddTask) {
      setAddTaskModalVisible(true);
      navigation?.setParams?.({ openAddTask: undefined });
    }
    let cancelled = false;
    if (p.dueDate) {
      setAnchorDate(p.dueDate);
    }
    if (p.logId) {
      (async () => {
        try {
          const ctx = await fetchTaskLogById(p.logId);
          if (!cancelled && ctx?.log?.due_date) setAnchorDate(ctx.log.due_date);
        } catch (_) {}
      })();
    }
    if (p.logId || p.dueDate) {
      navigation?.setParams?.({ logId: undefined, dueDate: undefined });
    }
    return () => {
      cancelled = true;
    };
  }, [route?.params?.view, route?.params?.openAddTask, route?.params?.logId, route?.params?.dueDate, navigation]);

  // ---- Data ----
  const { weeks, month } = useMemo(() => monthWeeks(anchorDate), [anchorDate]);
  const gridStart = weeks[0].days[0].date;
  const gridEnd = weeks[weeks.length - 1].days[6].date;

  const {
    data: rules = [],
    isLoading: rulesLoading,
    error: rulesError,
    refetch: refetchRules,
  } = useQuery({
    queryKey: ['schedule_rules'],
    queryFn: () => fetchScheduleRules(),
    staleTime: 30 * 1000,
  });

  const { data: categories = [], isLoading: catLoading } = useQuery({
    queryKey: ['schedule_hierarchy', 'categories'],
    queryFn: fetchCategories,
    staleTime: 5 * 60 * 1000,
  });
  const { data: groups = [], isLoading: grpLoading } = useQuery({
    queryKey: ['schedule_hierarchy', 'groups'],
    queryFn: () => fetchGroups(),
    staleTime: 5 * 60 * 1000,
  });
  const { data: equipmentList = [], isLoading: eqLoading } = useQuery({
    queryKey: ['schedule_hierarchy', 'equipment'],
    queryFn: () => fetchEquipment({ activeOnly: true, includeRelations: false }),
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: logs = [],
    isLoading: logsLoading,
    error: logsError,
    refetch: refetchLogs,
  } = useQuery({
    queryKey: ['task_logs', 'schedule_grid', gridStart, gridEnd],
    queryFn: () => fetchTaskLogs(gridStart, gridEnd),
    staleTime: 20 * 1000,
  });

  const { groups: workerGroupsList = [] } = useWorkerGroups();
  const workerGroupMap = useMemo(() => new Map(workerGroupsList.map((g) => [g.id, g])), [workerGroupsList]);

  const invalidateAll = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['schedule_rules'] });
    queryClient.invalidateQueries({ queryKey: ['task_logs'] });
    queryClient.invalidateQueries({ queryKey: ['taskLogs'] });
    queryClient.invalidateQueries({ queryKey: ['daily_reports'] });
    queryClient.invalidateQueries({ queryKey: ['submitted_reports_count'] });
  }, [queryClient]);

  // ---- Build the grid model ----
  const todayStr = formatDate(new Date());
  const q = searchQuery.trim().toLowerCase();

  const logMap = useMemo(() => {
    const m = new Map();
    logs.forEach((l) => m.set(`${l.rule_id}_${l.due_date}`, l));
    return m;
  }, [logs]);

  // equipmentId -> [{ rule, dates:Set }]
  const rulesByEquipment = useMemo(() => {
    const map = new Map();
    for (const rule of rules) {
      if (filters.group !== 'all') {
        if (filters.group === 'unassigned' ? !!rule.worker_group_id : rule.worker_group_id !== filters.group) continue;
      }
      if (filters.freq !== 'all' && rule.frequency !== filters.freq) continue;
      const dates = new Set(expandRuleDueDates(rule, gridStart, gridEnd));
      const entry = { rule, dates };
      const list = map.get(rule.equipment_id) || [];
      list.push(entry);
      map.set(rule.equipment_id, list);
    }
    return map;
  }, [rules, filters.group, filters.freq, gridStart, gridEnd]);

  const filterActive = filters.group !== 'all' || filters.freq !== 'all' || !!q;

  // categories -> groups -> equipment, respecting filters
  const model = useMemo(() => {
    const sortedCats = [...categories].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    const out = [];
    for (const cat of sortedCats) {
      if (filters.system && filters.system !== 'ALL' && cat.code !== filters.system) continue;
      const catGroups = groups
        .filter((g) => g.category_id === cat.id)
        .sort((a, b) => Number(a.item_no) - Number(b.item_no));
      const groupModels = [];
      for (const grp of catGroups) {
        let eqs = equipmentList
          .filter((e) => e.group_id === grp.id)
          .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
        if (eqs.length === 0) continue;
        if (q) {
          const groupMatches = grp.name.toLowerCase().includes(q);
          if (!groupMatches) eqs = eqs.filter((e) => (e.name || '').toLowerCase().includes(q));
        }
        if (filterActive) eqs = eqs.filter((e) => (rulesByEquipment.get(e.id) || []).length > 0);
        if (eqs.length === 0) continue;
        groupModels.push({ group: grp, equipment: eqs });
      }
      if (groupModels.length > 0) out.push({ category: cat, groups: groupModels });
    }
    return out;
  }, [categories, groups, equipmentList, filters.system, q, filterActive, rulesByEquipment]);

  // entries due on a date for a list of equipment
  const entriesFor = useCallback(
    (eqs, date) => {
      const res = [];
      for (const eq of eqs) {
        const list = rulesByEquipment.get(eq.id) || [];
        for (const { rule, dates } of list) {
          if (dates.has(date)) {
            const log = logMap.get(`${rule.id}_${date}`) || null;
            res.push({ equipment: eq, rule, log, state: getTaskState(date, log, todayStr) });
          }
        }
      }
      return res;
    },
    [rulesByEquipment, logMap, todayStr]
  );

  const summarize = (entries) => {
    const freqSet = new Set(entries.map((e) => e.rule.frequency));
    const freqs = sortFreqs(freqSet);
    const done = entries.filter((e) => e.state === 'done').length;
    const issue = entries.some((e) => e.state === 'issue' || e.log?.result === 'issue');
    const overdue = entries.some((e) => e.state === 'overdue');
    return { freqs, done, issue, overdue, total: entries.length };
  };

  // ---- Handlers ----
  const shiftMonth = (delta) => {
    const d = parseDate(month.start);
    d.setMonth(d.getMonth() + delta);
    setAnchorDate(formatDate(d));
  };

  const toggleCat = (id) => setCollapsedCats((c) => ({ ...c, [id]: !c[id] }));
  const toggleGroup = (id) => setExpandedGroups((c) => ({ ...c, [id]: !c[id] }));

  const openCell = (title, date, entries) => {
    if (!entries.length) return;
    setCellDetail({ title, date, entries });
  };

  const openEditRule = (rule) => {
    setCellDetail(null);
    setEditingRule(rule);
    setEditFreq(rule.frequency || 'd');
    setEditStartDate(rule.start_date || todayStr);
    setEditEndDate(rule.end_date || '');
    setEditWeekday(rule.weekday || 1);
    setEditNotes(rule.notes || '');
    setEditGroupId(rule.worker_group_id || null);
    setEditModalVisible(true);
  };

  const handleSaveEditRule = async () => {
    if (!editingRule?.id) return;
    setModalSaving(true);
    try {
      await updateScheduleRule(editingRule.id, {
        frequency: editFreq,
        start_date: editStartDate,
        end_date: editEndDate.trim() ? editEndDate.trim() : null,
        weekday: editFreq === 'w' ? editWeekday : null,
        notes: editNotes.trim() ? editNotes.trim() : null,
      });
      if (isConfigured && supabase) {
        await supabase.rpc('set_rules_group', {
          p_rule_ids: [editingRule.id],
          p_group_id: editGroupId || null,
        });
      }
      toast.success('Schedule updated');
      setEditModalVisible(false);
      invalidateAll();
    } catch (err) {
      toast.error(mapError(err));
    } finally {
      setModalSaving(false);
    }
  };

  const handleDeleteRule = async (ruleId) => {
    if (!ruleId) return;
    let totalLogs = 0;
    try {
      const counts = await countRuleTaskLogs(ruleId);
      totalLogs = counts.total;
    } catch (_) {}
    runAction({
      confirm: {
        title: 'Delete Rule?',
        message:
          totalLogs > 0
            ? `This schedule rule and ${totalLogs} task records will be removed. This cannot be undone.`
            : 'This schedule rule will be removed. This cannot be undone.',
        confirmText: 'Delete Rule',
        cancelText: 'Cancel',
        tone: 'danger',
        icon: 'trash-outline',
      },
      loading: 'Deleting schedule rule...',
      action: async () => {
        await deleteScheduleRule(ruleId);
      },
      success: 'Schedule rule deleted',
      onSuccess: () => {
        setEditModalVisible(false);
        setEditingRule(null);
        invalidateAll();
      },
    });
  };

  const filterSections = useMemo(
    () => [
      {
        key: 'system',
        label: 'System',
        type: 'single',
        options: [
          { value: 'ALL', label: 'All Systems' },
          { value: 'A', label: 'A - Inverter Station Area' },
          { value: 'B', label: 'B - PV Field Area' },
          { value: 'C', label: 'C - MV & LV System' },
          { value: 'D', label: 'D - Other System' },
        ],
      },
      {
        key: 'group',
        label: 'Worker group',
        type: 'single',
        options: [
          { value: 'all', label: 'All' },
          { value: 'unassigned', label: 'Unassigned' },
          ...workerGroupsList.map((g) => ({ value: g.id, label: g.name, dot: g.color || colors.primary })),
        ],
      },
      {
        key: 'freq',
        label: 'Frequency',
        type: 'single',
        options: [
          { value: 'all', label: 'All' },
          { value: 'd', label: 'd - Daily' },
          { value: 'w', label: 'w - Weekly' },
          { value: 'M', label: 'M - Monthly' },
          { value: 'Q', label: 'Q - Quarterly' },
          { value: 'SA', label: 'SA - Semi-annual' },
        ],
      },
    ],
    [workerGroupsList]
  );

  const rowCount = model.reduce((n, c) => n + c.groups.length, 0);
  const loading = rulesLoading || catLoading || grpLoading || eqLoading || logsLoading;
  const error = rulesError?.message || logsError?.message || '';
  const fmtShort = (str) => parseDate(str).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const dateLine =
    todayStr >= month.start && todayStr <= month.end
      ? parseDate(todayStr).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
      : `${fmtShort(month.start)} - ${fmtShort(month.end)}`;
  const firstWW = weeks[0].no;
  const lastWW = weeks[weeks.length - 1].no;

  // ---- Renderers ----
  const renderMarker = (entries, onPress, label) => {
    if (!entries.length) return <View style={styles.cell} />;
    const s = summarize(entries);
    const allDone = s.done === s.total;
    const state = allDone ? TILE.done : s.issue ? TILE.issue : s.overdue ? TILE.overdue : TILE.planned;
    const codes = s.freqs.map((f) => (f === 'd' ? 'D' : f === 'w' ? 'W' : f));
    const textColor = state.text || (FREQ_CHIP[s.freqs[s.freqs.length - 1]] || FREQ_CHIP.d).text;
    return (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.75}
        style={styles.cell}
        {...a11yRole('button')}
        accessibilityLabel={label}
      >
        <View style={[styles.tile, { backgroundColor: state.bg, borderColor: state.border }]}>
          <Text style={[styles.tileText, { color: textColor }]} numberOfLines={1}>
            {codes.join('\u00B7')}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  const renderDayCells = (entriesByDate, titleFor) =>
    weeks.map((w) =>
      w.days.map((d) => {
        const entries = entriesByDate(d.date);
        return (
          <View
            key={d.date}
            style={[
              styles.cellWrap,
              d.isWeekend && styles.cellWeekend,
              !d.inMonth && styles.cellOutside,
              d.isToday && styles.cellToday,
            ]}
          >
            {renderMarker(entries, () => openCell(titleFor, d.date, entries), `${titleFor} ${d.date}`)}
          </View>
        );
      })
    );

  const leftWidth = itemW + nameW;

  const leftRows = [];
  const rightRows = [];

  model.forEach(({ category, groups: gms }) => {
    const collapsed = !!collapsedCats[category.id];
    leftRows.push(
      <TouchableOpacity
        key={`cl_${category.id}`}
        style={[styles.catLeft, { width: leftWidth }]}
        onPress={() => toggleCat(category.id)}
        activeOpacity={0.8}
        {...a11yRole('button')}
        accessibilityLabel={`${collapsed ? 'Expand' : 'Collapse'} ${category.name}`}
      >
        <Ionicons name={collapsed ? 'chevron-forward' : 'chevron-down'} size={16} color={colors.dark} />
        <Text style={styles.catText} numberOfLines={1}>
          {category.code}. {String(category.name).toUpperCase()}
        </Text>
        <Text style={styles.catCount}>{gms.length}</Text>
      </TouchableOpacity>
    );
    rightRows.push(
      <View key={`cr_${category.id}`} style={styles.catRight}>
        {weeks.map((w) => w.days.map((d) => (
          <View key={d.date} style={[styles.catCell, d.isToday && styles.cellToday]} />
        )))}
      </View>
    );
    if (collapsed) return;

    gms.forEach(({ group, equipment }) => {
      const isMulti = equipment.length > 1;
      const open = !!expandedGroups[group.id];
      const groupDots = new Set();
      equipment.forEach((e) =>
        (rulesByEquipment.get(e.id) || []).forEach(({ rule }) => {
          if (rule.worker_group_id) groupDots.add(rule.worker_group_id);
        })
      );

      leftRows.push(
        <View key={`gl_${group.id}`} style={styles.rowLeft}>
          <View style={[styles.itemNoCell, { width: itemW }]}>
            <Text style={styles.itemNoText}>{group.item_no}</Text>
          </View>
          <TouchableOpacity
            style={[styles.nameCell, { width: nameW }]}
            onPress={() => (isMulti ? toggleGroup(group.id) : null)}
            disabled={!isMulti}
            activeOpacity={0.8}
            {...a11yRole('button')}
            accessibilityLabel={isMulti ? `${open ? 'Collapse' : 'Expand'} ${group.name}` : group.name}
          >
            {isMulti ? (
              <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textSecondary} />
            ) : (
              <View style={{ width: 14 }} />
            )}
            <Text style={styles.groupNameText} numberOfLines={1}>{isMulti ? group.name : equipment[0].name}</Text>
            {isMulti ? <Text style={styles.unitCount}>{equipment.length}</Text> : null}
            {[...groupDots].slice(0, 3).map((gid) => (
              <View
                key={gid}
                style={[styles.wgDot, { backgroundColor: workerGroupMap.get(gid)?.color || colors.primary }]}
              />
            ))}
          </TouchableOpacity>
        </View>
      );
      rightRows.push(
        <View key={`gr_${group.id}`} style={styles.rowRight}>
          {renderDayCells((date) => entriesFor(equipment, date), isMulti ? group.name : equipment[0].name)}
        </View>
      );

      if (isMulti && open) {
        equipment.forEach((eq, idx) => {
          leftRows.push(
            <View key={`el_${eq.id}`} style={[styles.rowLeft, styles.unitRowBg]}>
              <View style={[styles.itemNoCell, { width: itemW }]}>
                <Text style={styles.itemNoSub}>{`${group.item_no}.${idx + 1}`}</Text>
              </View>
              <View style={[styles.nameCell, { width: nameW, paddingLeft: 28 }]}>
                <Text style={styles.unitNameText} numberOfLines={1}>{eq.name}</Text>
              </View>
            </View>
          );
          rightRows.push(
            <View key={`er_${eq.id}`} style={[styles.rowRight, styles.unitRowBg]}>
              {renderDayCells((date) => entriesFor([eq], date), eq.name)}
            </View>
          );
        });
      }
    });
  });

  return (
    <View style={styles.screen}>
      <Header
        title="Maintenance Schedule"
        subtitle={`Work Week ${firstWW}${lastWW !== firstWW ? ` - ${lastWW}` : ''} • ${month.monthName} ${month.year}`}
        navigation={navigation}
        rightAction={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {Platform.OS === 'web' && isAdmin && (
              <TouchableOpacity
                style={styles.exportExcelBtn}
                onPress={() => setExportModalVisible(true)}
                activeOpacity={0.8}
                {...a11yRole('button')}
              >
                <Ionicons name="download-outline" size={17} color={colors.primary} />
                <Text style={styles.exportExcelText}>Export Excel</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.newRuleBtn}
              onPress={() => setAddTaskModalVisible(true)}
              activeOpacity={0.8}
              {...a11yRole('button')}
            >
              <Ionicons name="add" size={18} color={colors.white} />
              <Text style={styles.newRuleText}>Add Task</Text>
            </TouchableOpacity>
          </View>
        }
      />

      <PageContainer>
        {error ? (
          <View style={styles.errorBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 8 }}>
              <Ionicons name="alert-circle" size={20} color="#DC2626" />
              <Text style={styles.errorBannerText}>{error}</Text>
            </View>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                refetchRules();
                refetchLogs();
              }}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.card}>
          {/* Toolbar */}
          <View style={styles.toolbar}>
            <View style={styles.monthNav}>
              <TouchableOpacity
                style={styles.iconNavBtn}
                onPress={() => shiftMonth(-1)}
                {...a11yRole('button')}
                accessibilityLabel="Previous month"
              >
                <Ionicons name="chevron-back" size={18} color={colors.dark} />
              </TouchableOpacity>
              <View style={styles.monthTitleWrap}>
                <Text style={styles.monthTitle}>{month.monthName} {month.year}</Text>
                <Text style={styles.monthDate}>{dateLine}</Text>
              </View>
              <TouchableOpacity
                style={styles.iconNavBtn}
                onPress={() => shiftMonth(1)}
                {...a11yRole('button')}
                accessibilityLabel="Next month"
              >
                <Ionicons name="chevron-forward" size={18} color={colors.dark} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.todayBtn}
                onPress={() => setAnchorDate(formatDate(new Date()))}
                {...a11yRole('button')}
              >
                <Text style={styles.todayBtnText}>Today</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={16} color={colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search equipment or activity..."
                placeholderTextColor={colors.textMuted}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')} accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>

            <FilterButton
              sections={filterSections}
              value={filters}
              onChange={handleFiltersChange}
              resultCount={rowCount}
            />
          </View>

          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 40 }} />
          ) : model.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="calendar-outline" size={32} color={colors.textMuted} />
              <Text style={styles.emptyText}>No equipment matches these filters</Text>
              <TouchableOpacity
                style={styles.clearBtn}
                onPress={() => {
                  setLocalFilters(DEFAULT_FILTERS);
                  setSearchQuery('');
                  setSelectedSystem('ALL');
                }}
                {...a11yRole('button')}
              >
                <Text style={styles.clearBtnText}>Clear filters</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.gridWrap}>
              {/* Left fixed pane */}
              <View style={[styles.leftPane, { width: leftWidth }]}>
                <View style={[styles.leftHead, { height: HEAD_WEEK_H + HEAD_DAY_H }]}>
                  <View style={[styles.itemNoCell, styles.leftHeadItem, { width: itemW }]}>
                    <Text style={styles.headText}>Item No.</Text>
                  </View>
                  <View style={[styles.nameCell, styles.leftHeadName, { width: nameW }]}>
                    <Text style={styles.headText}>Equipment</Text>
                  </View>
                </View>
                {leftRows}
              </View>

              {/* Scrollable day pane */}
              <ScrollView horizontal showsHorizontalScrollIndicator style={styles.rightScroll}>
                <View>
                  <View style={styles.weekHeadRow}>
                    {weeks.map((w) => (
                      <View key={w.days[0].date} style={[styles.weekHead, { width: DAY_W * 7 }]}>
                        <Text style={styles.weekHeadText}>WORK WEEK {w.no}</Text>
                      </View>
                    ))}
                  </View>
                  <View style={styles.dayHeadRow}>
                    {weeks.map((w) =>
                      w.days.map((d) => (
                        <View
                          key={d.date}
                          style={[
                            styles.dayHead,
                            d.isWeekend && styles.cellWeekend,
                            !d.inMonth && styles.cellOutside,
                            d.isToday && styles.dayHeadToday,
                          ]}
                        >
                          <Text style={[styles.dayLetter, d.isToday && styles.dayTodayText]}>{d.letter}</Text>
                          <Text style={[styles.dayNum, d.isToday && styles.dayTodayText]}>{d.dayNum}</Text>
                        </View>
                      ))
                    )}
                  </View>
                  {rightRows}
                </View>
              </ScrollView>
            </View>
          )}

          {/* Legend */}
          <View style={styles.legend}>
            <Text style={styles.legendTitle}>Markings</Text>
            {FREQ_ORDER.map((f) => (
              <View key={f} style={styles.legendItem}>
                <Text style={[styles.legendLetter, { color: FREQ_CHIP[f].text }]}>{f === 'd' ? 'D' : f === 'w' ? 'W' : f}</Text>
                <Text style={styles.legendText}>
                  {{ d: 'Daily', w: 'Weekly', M: 'Monthly', Q: 'Quarterly', SA: 'Semi-annual' }[f]}
                </Text>
              </View>
            ))}
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: TILE.done.bg, borderColor: TILE.done.border }]} />
              <Text style={styles.legendText}>Done (approved)</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: TILE.issue.bg, borderColor: TILE.issue.border }]} />
              <Text style={styles.legendText}>Issue</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: TILE.overdue.bg, borderColor: TILE.overdue.border }]} />
              <Text style={styles.legendText}>Overdue</Text>
            </View>
          </View>
        </View>

        {/* Day / equipment detail */}
        <Modal
          visible={!!cellDetail}
          transparent
          animationType="fade"
          onRequestClose={() => setCellDetail(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle} numberOfLines={1}>{cellDetail?.title}</Text>
                  <Text style={styles.modalSub}>{cellDetail?.date}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setCellDetail(null)}
                  {...a11yRole('button')}
                  accessibilityLabel="Close"
                >
                  <Ionicons name="close" size={24} color={colors.dark} />
                </TouchableOpacity>
              </View>
              <ScrollView style={{ maxHeight: 420 }}>
                {(cellDetail?.entries || []).map((en) => {
                  const wg = workerGroupMap.get(en.rule.worker_group_id);
                  return (
                    <View key={`${en.rule.id}_${en.equipment.id}`} style={styles.entryRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.entryName} numberOfLines={1}>{en.equipment.name}</Text>
                        <View style={styles.entryMeta}>
                          <FrequencyBadge freq={en.rule.frequency} size="small" />
                          <View style={[styles.wgDot, { backgroundColor: wg?.color || colors.border, marginLeft: 8 }]} />
                          <Text style={styles.entryGroup} numberOfLines={1}>{wg?.name || 'Unassigned'}</Text>
                        </View>
                        {en.log?.notes ? (
                          <Text style={styles.entryNote} numberOfLines={2}>{en.log.notes}</Text>
                        ) : null}
                      </View>
                      <TaskStatusChip status={en.state} size="small" />
                      {isAdmin ? (
                        <TouchableOpacity
                          style={styles.entryEdit}
                          onPress={() => openEditRule(en.rule)}
                          {...a11yRole('button')}
                          accessibilityLabel={`Edit schedule for ${en.equipment.name}`}
                        >
                          <Ionicons name="create-outline" size={18} color={colors.primary} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </Modal>

        {/* Edit Rule Modal */}
        <Modal
          visible={editModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setEditModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Edit Schedule Rule</Text>
                <TouchableOpacity
                  onPress={() => setEditModalVisible(false)}
                  {...a11yRole('button')}
                  accessibilityLabel="Close"
                >
                  <Ionicons name="close" size={24} color={colors.dark} />
                </TouchableOpacity>
              </View>

              <ScrollView>
                <Text style={styles.modalFieldLabel}>Frequency Code</Text>
                <View style={styles.modalFreqRow}>
                  {FREQ_ORDER.map((f) => (
                    <TouchableOpacity
                      key={f}
                      style={[styles.modalFreqBtn, editFreq === f && styles.modalFreqBtnSelected]}
                      onPress={() => setEditFreq(f)}
                      {...a11yRole('button')}
                    >
                      <FrequencyBadge freq={f} size="small" />
                    </TouchableOpacity>
                  ))}
                </View>

                {editFreq === 'w' && (
                  <View style={{ marginTop: 10 }}>
                    <Text style={styles.modalFieldLabel}>Weekday (1=Mon ... 7=Sun)</Text>
                    <View style={styles.modalFreqRow}>
                      {[1, 2, 3, 4, 5, 6, 7].map((num) => (
                        <TouchableOpacity
                          key={num}
                          style={[styles.modalFreqBtn, editWeekday === num && styles.modalFreqBtnSelected]}
                          onPress={() => setEditWeekday(num)}
                          {...a11yRole('button')}
                        >
                          <Text style={{ fontWeight: '700', color: editWeekday === num ? colors.white : colors.dark }}>
                            {num}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}

                <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>Start Date (YYYY-MM-DD)</Text>
                <TextInput style={styles.modalInput} value={editStartDate} onChangeText={setEditStartDate} />

                <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>End Date (YYYY-MM-DD or blank)</Text>
                <TextInput
                  style={styles.modalInput}
                  value={editEndDate}
                  onChangeText={setEditEndDate}
                  placeholder="Optional"
                />

                <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>Notes</Text>
                <TextInput
                  style={[styles.modalInput, { minHeight: 60 }]}
                  value={editNotes}
                  onChangeText={setEditNotes}
                  multiline
                />

                <Text style={[styles.modalFieldLabel, { marginTop: 16 }]}>Assign to Worker Group</Text>
                <WorkerGroupSelect
                  selectedGroupId={editGroupId}
                  onSelectGroup={setEditGroupId}
                  allowUnassigned={true}
                  disabled={modalSaving}
                />

                <View style={styles.modalBtnRowSplit}>
                  {editingRule?.id ? (
                    <TouchableOpacity
                      style={styles.modalDeleteBtn}
                      onPress={() => {
                        const targetRuleId = editingRule.id;
                        setEditModalVisible(false);
                        handleDeleteRule(targetRuleId);
                      }}
                      disabled={modalSaving}
                      {...a11yRole('button')}
                    >
                      <Ionicons name="trash-outline" size={16} color="#DC2626" />
                      <Text style={styles.modalDeleteText}>Delete Rule</Text>
                    </TouchableOpacity>
                  ) : (
                    <View />
                  )}
                  <View style={styles.modalBtnRight}>
                    <TouchableOpacity
                      style={styles.modalCancelBtn}
                      onPress={() => setEditModalVisible(false)}
                      {...a11yRole('button')}
                    >
                      <Text style={styles.modalCancelText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.modalSaveBtn}
                      onPress={handleSaveEditRule}
                      disabled={modalSaving}
                      {...a11yRole('button')}
                    >
                      {modalSaving ? (
                        <ActivityIndicator color={colors.white} size="small" />
                      ) : (
                        <Text style={styles.modalSaveText}>Save Changes</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>

        <ExportScheduleModal
          visible={exportModalVisible}
          onClose={() => setExportModalVisible(false)}
          initialPeriodType="month"
        />

        <TaskFormModal
          visible={addTaskModalVisible}
          onClose={() => setAddTaskModalVisible(false)}
          initialStartDate={anchorDate}
          onCreated={({ startDate }) => {
            if (startDate) setAnchorDate(startDate);
            invalidateAll();
          }}
        />
      </PageContainer>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  monthNav: { flexDirection: 'row', alignItems: 'center', marginRight: 12, marginVertical: 4 },
  monthTitleWrap: { marginHorizontal: 10, minWidth: 130, alignItems: 'center' },
  monthTitle: { fontSize: 16, fontWeight: '800', color: colors.dark, textAlign: 'center' },
  monthDate: { fontSize: 11, fontWeight: '600', color: colors.textMuted, marginTop: 1, textAlign: 'center' },
  gridWrap: { flexDirection: 'row' },
  leftPane: { borderRightWidth: 1, borderRightColor: colors.border, backgroundColor: colors.white },
  rightScroll: { flex: 1 },
  leftHead: { flexDirection: 'row', backgroundColor: '#142D4E', borderBottomWidth: 1, borderBottomColor: colors.border },
  leftHeadItem: { height: '100%' },
  leftHeadName: { height: '100%', paddingLeft: 12 },
  headText: { fontSize: 11, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.8 },
  itemNoCell: { width: LEFT_ITEM_W, alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderRightColor: colors.borderLight },
  itemNoText: { fontSize: 13, fontWeight: '700', color: colors.dark },
  itemNoSub: { fontSize: 12, color: colors.textSecondary },
  nameCell: { width: LEFT_NAME_W, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, justifyContent: 'flex-start' },
  rowLeft: { flexDirection: 'row', height: ROW_H, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  rowRight: { flexDirection: 'row', height: ROW_H, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  unitRowBg: { backgroundColor: '#FAFAFA' },
  groupNameText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.dark, marginLeft: 4 },
  unitNameText: { flex: 1, fontSize: 13, color: colors.textSecondary },
  unitCount: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, backgroundColor: '#F1F5F9', borderRadius: 8, paddingHorizontal: 6, marginLeft: 6 },
  wgDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 4 },
  catLeft: { width: LEFT_ITEM_W + LEFT_NAME_W, height: CAT_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, backgroundColor: '#EEF3F8', borderBottomWidth: 1, borderBottomColor: colors.border },
  catText: { flex: 1, fontSize: 13, fontWeight: '800', color: colors.dark, marginLeft: 6 },
  catCount: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  catRight: { flexDirection: 'row', height: CAT_H, backgroundColor: '#EEF3F8', borderBottomWidth: 1, borderBottomColor: colors.border },
  catCell: { width: DAY_W, height: CAT_H, borderRightWidth: 1, borderRightColor: colors.borderLight },
  weekHeadRow: { flexDirection: 'row', height: HEAD_WEEK_H },
  weekHead: { height: HEAD_WEEK_H, alignItems: 'center', justifyContent: 'center', backgroundColor: '#142D4E', borderRightWidth: 1, borderRightColor: 'rgba(255,255,255,0.18)' },
  weekHeadText: { fontSize: 11, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.8 },
  dayHeadRow: { flexDirection: 'row', height: HEAD_DAY_H, backgroundColor: '#F8FAFC', borderBottomWidth: 1, borderBottomColor: colors.border },
  dayHead: { width: DAY_W, height: HEAD_DAY_H, alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderRightColor: colors.borderLight },
  dayHeadToday: { backgroundColor: colors.primary },
  dayLetter: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  dayNum: { fontSize: 14, fontWeight: '800', color: colors.dark },
  dayTodayText: { color: '#FFFFFF' },
  cellWrap: { width: DAY_W, height: ROW_H, borderRightWidth: 1, borderRightColor: colors.borderLight },
  cellWeekend: { backgroundColor: '#F6F8FB' },
  cellOutside: { opacity: 0.45 },
  cellToday: { backgroundColor: '#EAF3FE' },
  cell: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  tile: { minWidth: 30, maxWidth: DAY_W - 6, height: 24, paddingHorizontal: 4, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tileText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
  legendTitle: { fontSize: 13, fontWeight: '800', color: colors.dark, marginRight: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', marginRight: 14, marginVertical: 3 },
  legendText: { fontSize: 13, color: colors.textSecondary, marginLeft: 5 },
  legendDot: { width: 16, height: 14, borderRadius: 4, borderWidth: 1 },
  legendLetter: { fontSize: 12, fontWeight: '800', marginRight: 4 },
  emptyCard: { alignItems: 'center', paddingVertical: 48 },
  emptyText: { fontSize: 15, color: colors.textSecondary, marginTop: 8 },
  clearBtn: { marginTop: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.primary },
  clearBtnText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  modalSub: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  entryRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  entryName: { fontSize: 15, fontWeight: '700', color: colors.dark },
  entryMeta: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  entryGroup: { fontSize: 13, color: colors.textSecondary, marginLeft: 6, flexShrink: 1 },
  entryNote: { fontSize: 13, color: colors.textSecondary, marginTop: 4 },
  entryEdit: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
  },
  errorBannerText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  exportExcelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    gap: 6,
  },
  exportExcelText: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: 12,
  },
  iconNavBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnRight: {
    flexDirection: 'row',
    gap: 8,
  },
  modalBtnRowSplit: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 20,
  },
  modalCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  modalContent: {
    backgroundColor: colors.white,
    width: '100%',
    maxWidth: 450,
    borderRadius: 16,
    padding: 20,
  },
  modalDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  modalDeleteText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '700',
  },
  modalFieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.dark,
    marginBottom: 6,
  },
  modalFreqBtn: {
    padding: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  modalFreqBtnSelected: {
    backgroundColor: colors.dark,
    borderColor: colors.dark,
  },
  modalFreqRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: colors.dark,
    backgroundColor: colors.white,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalSaveBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    minWidth: 100,
    alignItems: 'center',
  },
  modalSaveText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.dark,
  },
  newRuleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  newRuleText: {
    color: colors.white,
    fontWeight: '700',
    fontSize: 12,
    marginLeft: 4,
  },
  retryBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    marginLeft: 8,
  },
  retryBtnText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  searchBox: {
    flex: 1,
    minWidth: 220,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.dark,
  },
  todayBtn: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  todayBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.dark,
  },
});

