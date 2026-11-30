import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchIssues, updateTaskIssue, ISSUE_STATUS_META } from '../../lib/dataService';
import Header from '../../components/Header';
import PageContainer from '../../components/PageContainer';
import Pagination from '../../components/Pagination';
import FilterButton from '../../components/FilterButton';
import IssueStatusChip from '../../components/IssueStatusChip';
import PhotoStrip from '../../components/PhotoStrip';
import { useToast } from '../../components/feedback';
import { formatDisplayDate } from '../../utils/dateFormat';
import { colors } from '../../theme';

const PAGE_SIZE = 10;
const STATUS_ORDER = ['open', 'in_progress', 'resolved'];
const FILTER_SECTIONS = [
  {
    key: 'status',
    label: 'Status',
    type: 'single',
    options: [
      { value: 'all', label: 'All statuses' },
      ...STATUS_ORDER.map((s) => ({ value: s, label: ISSUE_STATUS_META[s].label })),
    ],
  },
];

const shortId = (id) => (id ? `ISS-${String(id).replace(/-/g, '').slice(0, 6).toUpperCase()}` : '-');
const taskName = (i) => i.rule?.equipment?.name || 'Task';
const reporter = (i) => i.reporter?.full_name || i.reporter?.email || 'Worker';
const groupName = (i) => i.worker_group?.name || '-';

export default function IssuesScreen({ navigation }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const wide = width >= 900;

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [draftStatus, setDraftStatus] = useState('open');
  const [draftRemarks, setDraftRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  const { data: issues = [], isLoading, error, refetch } = useQuery({
    queryKey: ['task_issues', 'admin'],
    queryFn: () => fetchIssues(),
    staleTime: 15 * 1000,
  });

  const counts = useMemo(() => {
    const c = { total: issues.length, open: 0, in_progress: 0, resolved: 0 };
    issues.forEach((i) => {
      if (c[i.status] !== undefined) c[i.status]++;
    });
    return c;
  }, [issues]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return issues.filter((i) => {
      if (status !== 'all' && i.status !== status) return false;
      if (!q) return true;
      return [i.description, taskName(i), groupName(i), reporter(i), shortId(i.id)]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [issues, search, status]);

  const pageItems = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  const openDetail = (i) => {
    setSelected(i);
    setDraftStatus(i.status);
    setDraftRemarks(i.admin_remarks || '');
  };

  const dirty =
    selected && (draftStatus !== selected.status || draftRemarks.trim() !== (selected.admin_remarks || '').trim());

  const handleSave = async () => {
    if (!selected || saving || !dirty) return;
    setSaving(true);
    try {
      await updateTaskIssue({ id: selected.id, status: draftStatus, adminRemarks: draftRemarks.trim() || null });
      ['task_issues', 'daily_report_detail', 'daily_reports'].forEach((k) =>
        queryClient.invalidateQueries({ queryKey: [k] })
      );
      toast.success('Issue updated.');
      setSelected(null);
    } catch (err) {
      toast.error(err?.message || 'Could not update the issue.');
    } finally {
      setSaving(false);
    }
  };

  const cards = [
    { key: 'all', label: 'Total Issues', value: counts.total, icon: 'albums-outline', color: colors.primary },
    { key: 'open', label: 'Open', value: counts.open, icon: 'alert-circle-outline', color: '#B45309' },
    { key: 'in_progress', label: 'In Progress', value: counts.in_progress, icon: 'time-outline', color: '#1C5089' },
    { key: 'resolved', label: 'Resolved', value: counts.resolved, icon: 'checkmark-circle-outline', color: '#1F7A4D' },
  ];

  return (
    <View style={styles.screen}>
      <Header
        title="Issues"
        subtitle="Problems reported by worker groups during daily tasks"
        navigation={navigation}
      />
      <PageContainer>
        <View style={styles.cardsRow}>
          {cards.map((c) => (
            <TouchableOpacity
              key={c.key}
              style={[styles.statCard, status === c.key && styles.statCardActive]}
              onPress={() => {
                setStatus(c.key);
                setPage(1);
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${c.label}: ${c.value}`}
            >
              <View style={[styles.statIcon, { backgroundColor: `${c.color}1A` }]}>
                <Ionicons name={c.icon} size={20} color={c.color} />
              </View>
              <Text style={styles.statValue}>{c.value}</Text>
              <Text style={styles.statLabel}>{c.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.controlsBar}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={16} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search issue, task, group or reporter..."
              placeholderTextColor={colors.textMuted}
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
            />
            {search ? (
              <TouchableOpacity onPress={() => setSearch('')}>
                <Ionicons name="close-circle" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <FilterButton
            sections={FILTER_SECTIONS}
            value={{ status }}
            onChange={(next) => {
              setStatus(next.status || 'all');
              setPage(1);
            }}
            resultCount={filtered.length}
            resultLabel="issues"
          />
        </View>

        {isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : error ? (
          <View style={styles.centerBox}>
            <Ionicons name="warning-outline" size={36} color={colors.textMuted} />
            <Text style={styles.emptyText}>{error.message || 'Could not load issues.'}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={() => refetch()}>
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : filtered.length === 0 ? (
          <View style={styles.centerBox}>
            <Ionicons name="checkmark-done-outline" size={40} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              {issues.length === 0 ? 'No issues have been reported.' : 'No issues match your filters.'}
            </Text>
          </View>
        ) : (
          <View style={styles.tableCard}>
            {wide ? (
              <View style={[styles.row, styles.headRow]}>
                <Text style={[styles.th, { width: 100 }]}>Issue ID</Text>
                <Text style={[styles.th, { flex: 2 }]}>Description</Text>
                <Text style={[styles.th, { flex: 1.2 }]}>Related task</Text>
                <Text style={[styles.th, { flex: 1 }]}>Group</Text>
                <Text style={[styles.th, { flex: 1 }]}>Reported by</Text>
                <Text style={[styles.th, { width: 100 }]}>Date</Text>
                <Text style={[styles.th, { width: 100 }]}>Status</Text>
                <Text style={[styles.th, { width: 70, textAlign: 'right' }]}>Actions</Text>
              </View>
            ) : null}
            {pageItems.map((i) =>
              wide ? (
                <TouchableOpacity key={i.id} style={styles.row} onPress={() => openDetail(i)} activeOpacity={0.7}>
                  <Text style={[styles.td, styles.mono, { width: 100 }]}>{shortId(i.id)}</Text>
                  <Text style={[styles.td, { flex: 2 }]} numberOfLines={2}>{i.description}</Text>
                  <Text style={[styles.td, { flex: 1.2 }]} numberOfLines={1}>{taskName(i)}</Text>
                  <Text style={[styles.td, { flex: 1 }]} numberOfLines={1}>{groupName(i)}</Text>
                  <Text style={[styles.td, { flex: 1 }]} numberOfLines={1}>{reporter(i)}</Text>
                  <Text style={[styles.td, { width: 100 }]}>{new Date(i.reported_at).toLocaleDateString()}</Text>
                  <View style={{ width: 100 }}>
                    <IssueStatusChip status={i.status} />
                  </View>
                  <View style={{ width: 70, alignItems: 'flex-end' }}>
                    <Text style={styles.link}>View</Text>
                  </View>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity key={i.id} style={styles.mobileCard} onPress={() => openDetail(i)} activeOpacity={0.7}>
                  <View style={styles.mobileTop}>
                    <Text style={[styles.td, styles.mono]}>{shortId(i.id)}</Text>
                    <IssueStatusChip status={i.status} />
                  </View>
                  <Text style={styles.mobileDesc} numberOfLines={2}>{i.description}</Text>
                  <Text style={styles.mobileMeta}>
                    {taskName(i)} • {groupName(i)}
                  </Text>
                  <Text style={styles.mobileMeta}>
                    {reporter(i)} • {new Date(i.reported_at).toLocaleDateString()}
                  </Text>
                </TouchableOpacity>
              )
            )}
            <Pagination
              currentPage={page}
              pageSize={PAGE_SIZE}
              totalItems={filtered.length}
              onPageChange={setPage}
              style={styles.pager}
            />
          </View>
        )}
      </PageContainer>

      <Modal visible={!!selected} transparent animationType="fade" onRequestClose={() => setSelected(null)}>
        <View style={styles.overlay}>
          <View style={styles.modal}>
            {selected ? (
              <>
                <View style={styles.modalHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalTitle}>Issue {shortId(selected.id)}</Text>
                    <Text style={styles.modalSub}>{taskName(selected)}</Text>
                  </View>
                  <TouchableOpacity onPress={() => setSelected(null)} accessibilityLabel="Close">
                    <Ionicons name="close" size={24} color={colors.dark} />
                  </TouchableOpacity>
                </View>
                <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
                  <Field label="Description" value={selected.description} />
                  {selected.remarks ? <Field label="Worker remarks" value={selected.remarks} /> : null}
                  {Array.isArray(selected.photo_paths) && selected.photo_paths.length > 0 ? (
                    <View>
                      <Text style={styles.fieldLabel}>Photos</Text>
                      <PhotoStrip paths={selected.photo_paths} title={taskName(selected)} size={84} />
                    </View>
                  ) : null}
                  <View style={styles.grid}>
                    <Field label="Related task" value={taskName(selected)} />
                    <Field label="Task date" value={selected.due_date ? formatDisplayDate(selected.due_date) : '-'} />
                    <Field label="Reporting group" value={groupName(selected)} />
                    <Field label="Reported by" value={reporter(selected)} />
                    <Field label="Reported at" value={new Date(selected.reported_at).toLocaleString()} />
                    <Field
                      label="Daily report"
                      value={selected.report ? `${selected.report.report_date} (${selected.report.status})` : 'Not submitted yet'}
                    />
                  </View>

                  <View>
                    <Text style={styles.fieldLabel}>Status</Text>
                    <View style={styles.statusRow}>
                      {STATUS_ORDER.map((s) => (
                        <TouchableOpacity
                          key={s}
                          style={[styles.statusBtn, draftStatus === s && styles.statusBtnOn]}
                          onPress={() => setDraftStatus(s)}
                          disabled={saving}
                        >
                          <Text style={[styles.statusBtnText, draftStatus === s && styles.statusBtnTextOn]}>
                            {ISSUE_STATUS_META[s].label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                  <View>
                    <Text style={styles.fieldLabel}>Admin remarks</Text>
                    <TextInput
                      style={styles.remarksInput}
                      value={draftRemarks}
                      onChangeText={setDraftRemarks}
                      placeholder="Add notes about the action taken..."
                      placeholderTextColor={colors.textMuted}
                      multiline
                      editable={!saving}
                    />
                  </View>
                  {selected.status_updated_at ? (
                    <Text style={styles.mobileMeta}>
                      Last updated {new Date(selected.status_updated_at).toLocaleString()}
                      {selected.updater?.full_name ? ` by ${selected.updater.full_name}` : ''}
                    </Text>
                  ) : null}
                </ScrollView>
                <View style={styles.modalFoot}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={() => setSelected(null)} disabled={saving}>
                    <Text style={styles.cancelText}>Close</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.saveBtn, (!dirty || saving) && { opacity: 0.45 }]}
                    onPress={handleSave}
                    disabled={!dirty || saving}
                  >
                    {saving ? <ActivityIndicator color={colors.white} /> : <Text style={styles.saveText}>Save changes</Text>}
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Field({ label, value }) {
  return (
    <View style={{ minWidth: 150, flexGrow: 1, flexBasis: '45%' }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value || '-'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  cardsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
  statCard: {
    flexGrow: 1,
    flexBasis: 150,
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 4,
  },
  statCardActive: { borderColor: colors.primary, backgroundColor: colors.primaryVeryLight },
  statIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  statValue: { fontSize: 24, fontWeight: '800', color: colors.dark },
  statLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: '600' },
  controlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    marginBottom: 16,
    gap: 10,
    zIndex: 100,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.dark, outlineStyle: 'none' },
  centerBox: { alignItems: 'center', justifyContent: 'center', padding: 48, gap: 10 },
  emptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  retryBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.primary },
  retryText: { color: colors.white, fontWeight: '700' },
  tableCard: {
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  headRow: { backgroundColor: colors.background, paddingVertical: 10 },
  th: { fontSize: 11, fontWeight: '800', color: colors.textSecondary, textTransform: 'uppercase' },
  td: { fontSize: 13, color: colors.dark },
  mono: { fontWeight: '700', color: colors.primaryDark },
  link: { fontSize: 13, fontWeight: '700', color: colors.primary },
  mobileCard: { padding: 14, gap: 6, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  mobileTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mobileDesc: { fontSize: 14, color: colors.dark, fontWeight: '600' },
  mobileMeta: { fontSize: 12, color: colors.textSecondary },
  pager: { padding: 12 },
  overlay: { flex: 1, backgroundColor: 'rgba(20,45,78,0.55)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modal: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '92%',
    backgroundColor: colors.white,
    borderRadius: 16,
    overflow: 'hidden',
  },
  modalHead: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.dark },
  modalSub: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  fieldLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', marginBottom: 4 },
  fieldValue: { fontSize: 14, color: colors.dark, lineHeight: 20 },
  statusRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  statusBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  statusBtnOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  statusBtnText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  statusBtnTextOn: { color: colors.white },
  remarksInput: {
    minHeight: 84,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    color: colors.dark,
    textAlignVertical: 'top',
  },
  modalFoot: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  cancelBtn: { paddingHorizontal: 18, height: 42, borderRadius: 10, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  cancelText: { fontWeight: '700', color: colors.dark },
  saveBtn: { paddingHorizontal: 20, height: 42, borderRadius: 10, backgroundColor: colors.primary, justifyContent: 'center', minWidth: 120, alignItems: 'center' },
  saveText: { color: colors.white, fontWeight: '800' },
});
