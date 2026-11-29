import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import FrequencyBadge from './FrequencyBadge';
import Pagination from './Pagination';
import FilterButton from './FilterButton';
import { useAction } from '../hooks/useAction';
import {
  fetchScheduleRules,
  fetchEquipment,
  fetchArchive,
  fetchProfiles,
  setUsersArchived,
  fetchOverdueToArchive,
  setScheduleRulesArchived,
  setEquipmentArchived,
  setOccurrencesArchived,
} from '../lib/dataService';
import { colors } from '../theme';

// One place to archive and restore tasks, overdue tasks and equipment.
// Archived items disappear from every list (admin and workers) until restored.

const TABS = [
  { key: 'tasks', label: 'Tasks', icon: 'list' },
  { key: 'overdue', label: 'Overdue', icon: 'alert-circle' },
  { key: 'equipment', label: 'Equipment', icon: 'tool' },
  { key: 'users', label: 'Users', icon: 'users' },
];


function fmtDate(str) {
  if (!str) return '';
  const [y, m, d] = String(str).split('-').map(Number);
  if (!y) return str;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function daysAgo(str) {
  const [y, m, d] = String(str).split('-').map(Number);
  const due = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(Math.round((today - due) / 86400000), 0);
}

// Turns a raw item into a row for display. Every row has a stable key.
function ruleRow(rule) {
  const eq = rule.equipment;
  return {
    key: `rule:${rule.id}`,
    title: eq?.name || 'Unknown equipment',
    sub: [
      eq?.group?.category?.code ? `System ${eq.group.category.code}` : null,
      eq?.group?.name,
      eq?.area,
      rule.worker_group?.name,
    ]
      .filter(Boolean)
      .join(' • '),
    freq: rule.frequency,
    search: `${eq?.name || ''} ${eq?.group?.name || ''} ${eq?.area || ''} ${rule.worker_group?.name || ''}`.toLowerCase(),
    payload: { id: rule.id },
  };
}

function overdueRow(item) {
  // item: either a due task from buildDueTasks or an archived_occurrences row ({ rule, due_date })
  const rule = item.rule;
  const eq = rule?.equipment;
  const dueDate = item.due_date;
  const late = daysAgo(dueDate);
  return {
    key: `occ:${rule?.id}:${dueDate}`,
    title: eq?.name || 'Unknown equipment',
    sub: [
      `Due ${fmtDate(dueDate)}${late > 0 ? ` (${late} day${late === 1 ? '' : 's'} late)` : ''}`,
      eq?.group?.name,
      eq?.area,
    ]
      .filter(Boolean)
      .join(' • '),
    freq: rule?.frequency,
    search: `${eq?.name || ''} ${eq?.group?.name || ''} ${eq?.area || ''} ${dueDate}`.toLowerCase(),
    payload: { rule_id: rule?.id, due_date: dueDate },
  };
}

function equipmentRow(eq) {
  return {
    key: `eq:${eq.id}`,
    title: eq.name,
    sub: [
      eq.group?.category?.code ? `System ${eq.group.category.code}` : null,
      eq.group?.name,
      eq.area,
      eq.unit_count > 1 ? `${eq.unit_count} units` : null,
    ]
      .filter(Boolean)
      .join(' • '),
    freq: null,
    freqs: eq.default_freq || [],
    search: `${eq.name || ''} ${eq.group?.name || ''} ${eq.area || ''}`.toLowerCase(),
    payload: { id: eq.id },
  };
}

function userRow(p) {
  const archived = p.status === 'disabled';
  const date = archived ? p.disabled_at : p.created_at;
  return {
    key: `user:${p.id}`,
    title: p.full_name || 'Unnamed user',
    sub: `Worker • ${archived ? 'Deactivated' : 'Joined'} ${date ? fmtDate(String(date).slice(0, 10)) : 'recently'}`,
    freq: null,
    search: `${p.full_name || ''} ${p.email || ''}`.toLowerCase(),
    payload: { id: p.id },
  };
}

export default function ArchiveManager() {
  const queryClient = useQueryClient();
  const runAction = useAction();

  const [tab, setTab] = useState('tasks');
  const [mode, setMode] = useState('active'); // active = can be archived, archived = can be restored
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState({}); // { [rowKey]: true }
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Active (not archived) items
  const rulesQ = useQuery({
    queryKey: ['schedule_rules', 'all'],
    queryFn: () => fetchScheduleRules(null),
    staleTime: 30 * 1000,
  });
  const equipmentQ = useQuery({
    queryKey: ['equipment_all'],
    queryFn: () => fetchEquipment({ activeOnly: false, includeRelations: true }),
    staleTime: 30 * 1000,
  });
  const overdueQ = useQuery({
    queryKey: ['overdue_to_archive'],
    queryFn: () => fetchOverdueToArchive(30),
    staleTime: 30 * 1000,
  });
  const profilesQ = useQuery({
    queryKey: ['profiles'],
    queryFn: fetchProfiles,
    staleTime: 30 * 1000,
  });
  // Archived items
  const archiveQ = useQuery({
    queryKey: ['archive'],
    queryFn: fetchArchive,
    staleTime: 0,
  });

  const rows = useMemo(() => {
    let list = [];
    if (tab === 'tasks') {
      list =
        mode === 'active'
          ? (rulesQ.data || []).map(ruleRow)
          : (archiveQ.data?.tasks || []).map(ruleRow);
    } else if (tab === 'overdue') {
      list =
        mode === 'active'
          ? (overdueQ.data || []).map(overdueRow)
          : (archiveQ.data?.overdue || []).map(overdueRow);
    } else if (tab === 'users') {
      // Only worker accounts can be archived (never admins)
      const workers = (profilesQ.data || []).filter((p) => p.role === 'worker');
      list =
        mode === 'active'
          ? workers.filter((p) => p.status !== 'disabled').map(userRow)
          : workers.filter((p) => p.status === 'disabled').map(userRow);
    } else {
      list =
        mode === 'active'
          ? (equipmentQ.data || []).filter((e) => !e.is_archived).map(equipmentRow)
          : (archiveQ.data?.equipment || []).map(equipmentRow);
    }
    const q = search.trim().toLowerCase();
    return q ? list.filter((r) => r.search.includes(q)) : list;
  }, [tab, mode, search, rulesQ.data, equipmentQ.data, overdueQ.data, archiveQ.data, profilesQ.data]);

  const archivedCounts = {
    tasks: archiveQ.data?.tasks?.length || 0,
    overdue: archiveQ.data?.overdue?.length || 0,
    equipment: archiveQ.data?.equipment?.length || 0,
    users: (profilesQ.data || []).filter((p) => p.role === 'worker' && p.status === 'disabled').length,
  };

  const loading =
    mode === 'archived'
      ? archiveQ.isLoading
      : tab === 'tasks'
        ? rulesQ.isLoading
        : tab === 'overdue'
          ? overdueQ.isLoading
          : tab === 'users'
            ? profilesQ.isLoading
            : equipmentQ.isLoading;
  const loadError = mode === 'archived' ? archiveQ.error : null;

  const pageCount = Math.max(Math.ceil(rows.length / pageSize), 1);
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const visibleRows = rows.slice(pageStart, pageStart + pageSize);
  const selectedRows = rows.filter((r) => selected[r.key]);
  const selectedCount = selectedRows.length;
  const allSelected = rows.length > 0 && selectedCount === rows.length;

  const resetSelection = () => setSelected({});
  const changeTab = (key) => {
    setTab(key);
    setSelected({});
    setSearch('');
    setPage(1);
  };
  const changeMode = (key) => {
    setMode(key);
    setSelected({});
    setPage(1);
  };
  const toggleRow = (key) => setSelected((prev) => ({ ...prev, [key]: !prev[key] }));
  const toggleAll = () => {
    if (allSelected) {
      resetSelection();
    } else {
      const next = {};
      rows.forEach((r) => {
        next[r.key] = true;
      });
      setSelected(next);
    }
  };

  const noun =
    tab === 'tasks' ? 'task' : tab === 'overdue' ? 'overdue task' : tab === 'users' ? 'user' : 'equipment';
  const nounPlural = tab === 'equipment' ? 'equipment' : `${noun}s`;

  const filterSections = [
    {
      key: 'type',
      label: 'Type',
      type: 'single',
      options: TABS.map((t) => ({ value: t.key, label: t.label })),
    },
    {
      key: 'status',
      label: 'Status',
      type: 'single',
      options: [
        { value: 'active', label: 'Active' },
        { value: 'archived', label: `Archived (${archivedCounts[tab]})` },
      ],
    },
  ];

  const handleApply = () => {
    if (selectedCount === 0) return;
    const archiving = mode === 'active';
    const count = selectedCount;
    const label = count === 1 ? noun : nounPlural;
    const payloads = selectedRows.map((r) => r.payload);

    let message;
    if (archiving) {
      message =
        tab === 'users'
          ? `Archive ${count} ${label}? They will be logged out and blocked from logging in until you restore them here.`
          : tab === 'equipment'
          ? `Archive ${count} ${label}? Their scheduled tasks are hidden too. Nobody will see them until you restore them here.`
          : `Archive ${count} ${label}? Nobody will see ${count === 1 ? 'it' : 'them'} until you restore ${count === 1 ? 'it' : 'them'} here.`;
    } else {
      message = `Restore ${count} ${label}? ${count === 1 ? 'It' : 'They'} will show up again for everyone.`;
    }

    runAction({
      confirm: {
        title: archiving ? 'Archive selected?' : 'Restore selected?',
        message,
        confirmText: archiving ? `Archive ${count}` : `Restore ${count}`,
        cancelText: 'Cancel',
        tone: archiving ? 'danger' : 'default',
        icon: archiving ? 'archive-outline' : 'arrow-undo-outline',
      },
      loading: archiving ? 'Archiving...' : 'Restoring...',
      action: async () => {
        if (tab === 'tasks') {
          await setScheduleRulesArchived(
            payloads.map((p) => p.id),
            archiving
          );
        } else if (tab === 'users') {
          await setUsersArchived(
            payloads.map((p) => p.id),
            archiving
          );
        } else if (tab === 'equipment') {
          await setEquipmentArchived(
            payloads.map((p) => p.id),
            archiving
          );
        } else {
          await setOccurrencesArchived(payloads, archiving);
        }
      },
      success: archiving ? `${count} ${label} archived` : `${count} ${label} restored`,
      onSuccess: () => {
        resetSelection();
        // Everything that lists tasks, equipment or reports must refresh
        queryClient.invalidateQueries();
      },
    });
  };

  return (
    <View style={styles.wrap}>
      {/* One toolbar: search + a single Filter button (type and status live inside it) */}
      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={`Search ${nounPlural}`}
            placeholderTextColor={colors.textMuted}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <FilterButton
          sections={filterSections}
          value={{ type: tab, status: mode }}
          onChange={(next) => {
            if (next.type && next.type !== tab) changeTab(next.type);
            if (next.status && next.status !== mode) changeMode(next.status);
          }}
          defaults={{ type: 'tasks', status: 'active' }}
          resultCount={rows.length}
          resultLabel={nounPlural}
        />
      </View>
      <Text style={styles.summary}>
        {TABS.find((t) => t.key === tab)?.label} · {mode === 'active' ? 'Active' : 'Archived'}
      </Text>

      {tab === 'overdue' && mode === 'active' ? (
        <Text style={styles.hint}>Tasks from the last 30 days that were never done.</Text>
      ) : null}
      {tab === 'overdue' && archiveQ.data?.overdueTableMissing ? (
        <Text style={styles.warn}>
          Archiving overdue tasks needs a one-time database update. Run docs/archive_migration_v2.sql in Supabase.
        </Text>
      ) : null}

      {/* Select all */}
      {rows.length > 0 ? (
        <TouchableOpacity style={styles.selectAllRow} onPress={toggleAll} activeOpacity={0.7}>
          <Ionicons
            name={allSelected ? 'checkbox' : selectedCount > 0 ? 'remove-circle-outline' : 'square-outline'}
            size={20}
            color={allSelected || selectedCount > 0 ? colors.primary : colors.textMuted}
          />
          <Text style={styles.selectAllText}>
            {allSelected ? 'Unselect all' : `Select all ${rows.length}`}
          </Text>
          {selectedCount > 0 ? <Text style={styles.selectedText}>{selectedCount} selected</Text> : null}
        </TouchableOpacity>
      ) : null}

      {/* List */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : loadError ? (
        <Text style={styles.warn}>
          Could not load the archive. Make sure docs/archive_migration.sql was run in Supabase.
        </Text>
      ) : rows.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name="file-tray-outline" size={28} color={colors.textMuted} />
          <Text style={styles.emptyText}>
            {search
              ? 'No matches.'
              : mode === 'archived'
                ? `No archived ${nounPlural}.`
                : tab === 'overdue'
                  ? 'No overdue tasks to archive.'
                  : `No ${nounPlural} to archive.`}
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {visibleRows.map((r) => {
            const isSel = !!selected[r.key];
            return (
              <TouchableOpacity
                key={r.key}
                style={[styles.row, isSel && styles.rowSelected]}
                onPress={() => toggleRow(r.key)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={isSel ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={isSel ? colors.primary : colors.textMuted}
                />
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {r.title}
                  </Text>
                  {r.sub ? (
                    <Text style={styles.rowSub} numberOfLines={2}>
                      {r.sub}
                    </Text>
                  ) : null}
                </View>
                {r.freq ? (
                  <FrequencyBadge freq={r.freq} size="small" />
                ) : r.freqs && r.freqs.length > 0 ? (
                  <View style={styles.freqs}>
                    {r.freqs.map((f) => (
                      <FrequencyBadge key={f} freq={f} size="small" />
                    ))}
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* Pagination */}
      {!loading && !loadError && rows.length > 0 ? (
        <Pagination
          currentPage={currentPage}
          pageSize={pageSize}
          totalItems={rows.length}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      ) : null}

      {/* Action */}
      <TouchableOpacity
        style={[
          styles.actionBtn,
          mode === 'archived' && styles.actionBtnRestore,
          selectedCount === 0 && styles.actionBtnDisabled,
        ]}
        onPress={handleApply}
        disabled={selectedCount === 0}
        activeOpacity={0.85}
      >
        <Ionicons
          name={mode === 'active' ? 'archive-outline' : 'arrow-undo-outline'}
          size={16}
          color={selectedCount === 0 ? colors.textMuted : mode === 'active' ? colors.white : colors.primaryDark}
        />
        <Text
          style={[
            styles.actionText,
            mode === 'archived' && styles.actionTextRestore,
            selectedCount === 0 && styles.actionTextDisabled,
          ]}
        >
          {mode === 'active' ? 'Archive selected' : 'Restore selected'}
          {selectedCount > 0 ? ` (${selectedCount})` : ''}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 10, zIndex: 100 },
  summary: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  hint: { fontSize: 12, color: colors.textMuted },
  warn: { fontSize: 12, color: '#92400E', backgroundColor: colors.warningLight, padding: 10, borderRadius: 8 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.dark, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) },
  selectAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  selectAllText: { fontSize: 13, fontWeight: '600', color: colors.dark },
  selectedText: { marginLeft: 'auto', fontSize: 12, fontWeight: '600', color: colors.primary },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 28, gap: 8 },
  emptyText: { fontSize: 13, color: colors.textMuted },
  list: { gap: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  rowSelected: { backgroundColor: colors.primaryVeryLight, borderColor: colors.primaryLight },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 14, fontWeight: '600', color: colors.dark },
  rowSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  freqs: { flexDirection: 'row', gap: 4 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: colors.darkSurface,
  },
  actionBtnRestore: { backgroundColor: colors.primaryVeryLight, borderWidth: 1, borderColor: colors.primaryLight },
  actionBtnDisabled: { backgroundColor: colors.borderLight, borderColor: colors.border },
  actionText: { fontSize: 14, fontWeight: '700', color: colors.white },
  actionTextRestore: { color: colors.primaryDark },
  actionTextDisabled: { color: colors.textMuted },
});
