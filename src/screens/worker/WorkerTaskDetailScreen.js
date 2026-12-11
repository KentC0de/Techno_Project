import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import {
  fetchScheduleRules,
  fetchTaskLogs,
  fetchGroupDailyReports,
  fetchIssues,
  upsertTaskLog,
} from '../../lib/dataService';
import { getTaskState, applyReportStatus } from '../../utils/taskStatus';
import { formatDate } from '../../utils/schedule';
import { formatDisplayDate } from '../../utils/dateFormat';
import TaskStatusChip from '../../components/TaskStatusChip';
import FrequencyBadge from '../../components/FrequencyBadge';
import IssueStatusChip from '../../components/IssueStatusChip';
import PhotoStrip from '../../components/PhotoStrip';
import PanelPicker from '../../components/PanelPicker';
import PhotoPicker from '../../components/PhotoPicker';
import { useToast } from '../../components/feedback';
import { taskActivityFor, fetchTaskPanelRows, fetchProfileNames, saveTaskPanels } from '../../lib/siteMapService';
import { a11yRole } from '../../utils/a11y';
import { colors } from '../../theme';

// Task details: information about one scheduled task, its issues, and the Report Issue button.
// Completion is set with the checkbox on the Today list; reporting an issue never completes the task.
export default function WorkerTaskDetailScreen({ navigation, route }) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const ruleId = route?.params?.ruleId || null;
  const dueDate = route?.params?.dueDate || null;
  const todayStr = formatDate(new Date());
  const toast = useToast();
  const queryClient = useQueryClient();

  const { groupByUser } = useWorkerGroups();
  const myGroupId = user?.id ? groupByUser[user.id] : null;

  const { data: rules = [], isLoading: rulesLoading } = useQuery({
    queryKey: ['schedule_rules', user?.id],
    queryFn: () => fetchScheduleRules(),
    enabled: !!user?.id,
    staleTime: 15 * 1000,
  });
  const { data: logs = [] } = useQuery({
    queryKey: ['task_logs', 'detail', ruleId, dueDate],
    queryFn: () => fetchTaskLogs(dueDate, dueDate),
    enabled: !!ruleId && !!dueDate,
    staleTime: 10 * 1000,
  });
  const { data: reports = [] } = useQuery({
    queryKey: ['daily_reports', 'history', myGroupId],
    queryFn: () => fetchGroupDailyReports(myGroupId, 30),
    enabled: !!myGroupId,
    staleTime: 15 * 1000,
  });
  const { data: issues = [], isLoading: issuesLoading } = useQuery({
    queryKey: ['task_issues', 'task', ruleId, dueDate],
    queryFn: () => fetchIssues({ ruleId, dueDate }),
    enabled: !!ruleId && !!dueDate,
    staleTime: 10 * 1000,
  });

  const rule = useMemo(() => rules.find((r) => r.id === ruleId) || null, [rules, ruleId]);
  const log = useMemo(
    () => logs.find((l) => l.rule_id === ruleId && l.due_date === dueDate) || null,
    [logs, ruleId, dueDate]
  );
  const report = reports.find((r) => r.report_date === dueDate) || null;
  const reportLocked = report?.status === 'submitted' || report?.status === 'reviewed';

  // Proof of work: remarks (optional) + photos (at least one before the task can be checked)
  const isChecked = log?.status === 'draft';
  const proofLocked = reportLocked || log?.status === 'submitted' || log?.status === 'done';
  const logPhotoKey = (Array.isArray(log?.photo_paths) ? log.photo_paths : []).join('|');
  const [proofPhotos, setProofPhotos] = useState([]);
  const [proofNote, setProofNote] = useState('');
  const [savingProof, setSavingProof] = useState(false);
  useEffect(() => {
    setProofPhotos(Array.isArray(log?.photo_paths) ? log.photo_paths : []);
    setProofNote(log?.notes || '');
  }, [log?.id, logPhotoKey, log?.notes]);
  const proofDirty = proofNote.trim() !== (log?.notes || '').trim() || proofPhotos.join('|') !== logPhotoKey;

  const handleSaveProof = async () => {
    if (proofPhotos.length === 0) {
      toast.error('Add at least one photo as proof.');
      return;
    }
    setSavingProof(true);
    try {
      const note = proofNote.trim();
      await upsertTaskLog({
        rule_id: ruleId,
        due_date: dueDate,
        status: 'draft',
        result: log?.result === 'issue' && note ? 'issue' : 'completed',
        notes: note || null,
        photo_paths: proofPhotos,
        done_by: user?.id || null,
      });
      ['task_logs', 'taskLogs', 'daily_report_detail', 'daily_reports'].forEach((k) =>
        queryClient.invalidateQueries({ queryKey: [k] })
      );
      toast.success(isChecked ? 'Proof saved' : 'Marked as done');
    } catch (err) {
      toast.error(err?.message || 'Could not save. Try again.');
    } finally {
      setSavingProof(false);
    }
  };

  const state = useMemo(() => {
    const task = { due_date: dueDate, log };
    const [adjusted] = applyReportStatus([task], report?.status ? { [dueDate]: report.status } : {});
    return getTaskState(dueDate, adjusted.log, todayStr);
  }, [dueDate, log, report?.status, todayStr]);

  const equipment = rule?.equipment || null;
  const eqGroup = equipment?.group || null;
  const category = eqGroup?.category || null;
  const location = [category ? `${category.code}. ${category.name}` : null, eqGroup?.name, equipment?.area]
    .filter(Boolean)
    .join(' • ');

  // Panels worked on (Module Cleaning, Grass Cutting, Under-table): shows only that area's site map
  const panelActivity = taskActivityFor(equipment);
  const { data: panelRows, isLoading: panelsLoading } = useQuery({
    queryKey: ['task_panels', ruleId, dueDate],
    queryFn: () => fetchTaskPanelRows(ruleId, dueDate),
    enabled: !!ruleId && !!dueDate && !!panelActivity,
    staleTime: 0,
    refetchInterval: 15 * 1000, // pick up what teammates save while this screen is open
    retry: false,
  });
  // Yours (can be changed) vs saved by teammates (shown in their own color, locked)
  const savedPanels = useMemo(
    () => (panelRows || []).filter((r) => r.selected_by === user?.id).map((r) => r.cell_id),
    [panelRows, user?.id]
  );
  const teammatePanelRows = useMemo(
    () => (panelRows || []).filter((r) => r.selected_by !== user?.id),
    [panelRows, user?.id]
  );
  const teammatePanels = useMemo(() => teammatePanelRows.map((r) => r.cell_id), [teammatePanelRows]);
  const teammateIds = useMemo(
    () => [...new Set(teammatePanelRows.map((r) => r.selected_by).filter(Boolean))],
    [teammatePanelRows]
  );
  const { data: teammateNames } = useQuery({
    queryKey: ['task_panel_people', teammateIds.join(',')],
    queryFn: async () => {
      try {
        return await fetchProfileNames(teammateIds);
      } catch (_) {
        return {};
      }
    },
    enabled: teammateIds.length > 0,
    staleTime: 5 * 60 * 1000,
  });
  const teammateLabel = teammateIds
    .map((id) => (teammateNames?.[id] || 'a teammate').split(' ')[0])
    .join(', ');
  const [pickedPanels, setPickedPanels] = useState([]);
  const [savingPanels, setSavingPanels] = useState(false);
  // Reset your picks only when YOUR saved panels change (not when a teammate saves)
  const savedKey = [...savedPanels].sort().join(',');
  useEffect(() => {
    setPickedPanels(savedPanels);

  }, [savedKey]);
  const panelsDirty = useMemo(() => {
    const a = [...savedPanels].sort().join(',');
    const b = [...pickedPanels].sort().join(',');
    return a !== b;
  }, [savedPanels, pickedPanels]);

  const handleSavePanels = async () => {
    setSavingPanels(true);
    try {
      await saveTaskPanels({ ruleId, dueDate, cellIds: pickedPanels, userId: user?.id });
      await queryClient.invalidateQueries({ queryKey: ['task_panels'] });
      await queryClient.invalidateQueries({ queryKey: ['sitemap_approved_tasks'] });
      toast.success('Panels saved');
    } catch (err) {
      toast.error(err?.message || 'Could not save the panels.');
    } finally {
      setSavingPanels(false);
    }
  };

  const goBack = () => {
    if (navigation?.canGoBack?.()) navigation.goBack();
    else navigation?.navigate?.('WorkerRoot');
  };

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
      <TouchableOpacity style={styles.backBtn} onPress={goBack} {...a11yRole('button')} accessibilityLabel="Go back">
        <Ionicons name="arrow-back" size={20} color={colors.dark} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Task Details</Text>
      <View style={{ width: 40 }} />
    </View>
  );

  if (!ruleId || !dueDate) {
    return (
      <View style={styles.screen}>
        {header}
        <View style={styles.center}>
          <Text style={styles.muted}>This task could not be opened. Go back and pick it again.</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {header}
      {rulesLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : !rule ? (
        <View style={styles.center}>
          <Text style={styles.muted}>This task is no longer available.</Text>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 190 + insets.bottom }]}>
            <View style={styles.sheet}>
              <View style={styles.titleRow}>
                <Text style={styles.sheetTitle}>{equipment?.name || 'Equipment'}</Text>
                <TaskStatusChip status={state} />
              </View>
              {location ? <Text style={styles.sheetDesc}>{location}</Text> : null}
              {rule.notes ? <Text style={styles.sheetDesc}>{rule.notes}</Text> : null}

              <View style={styles.datesRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Scheduled date</Text>
                  <View style={styles.dateLine}>
                    <Ionicons name="calendar-outline" size={16} color={colors.textSecondary} />
                    <Text style={styles.dateText}>{formatDisplayDate(dueDate)}</Text>
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Frequency</Text>
                  <View style={styles.dateLine}>
                    <FrequencyBadge freq={rule.frequency} size="small" />
                  </View>
                </View>
              </View>

              {panelActivity ? (
                <>
                  <View style={styles.sectionRow}>
                    <Text style={styles.sectionTitle}>Panels worked on</Text>
                    <Text style={styles.sectionCount}>{pickedPanels.length + teammatePanels.length} saved</Text>
                  </View>
                  {panelsLoading ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : (
                    <View style={styles.panelBox}>
                      <PanelPicker
                        area={equipment.area}
                        selectedIds={pickedPanels}
                        onChange={setPickedPanels}
                        disabled={reportLocked}
                        lockedIds={teammatePanels}
                        lockedLabel="saved by a teammate"
                      />
                      {teammatePanels.length > 0 ? (
                        <Text style={styles.teammateNote}>
                          {teammatePanels.length} panel{teammatePanels.length === 1 ? '' : 's'} already saved by {teammateLabel}
                        </Text>
                      ) : null}
                    </View>
                  )}
                </>
              ) : null}
            </View>

            {!proofLocked ? (
              <View style={styles.card}>
                <View style={styles.cardTitleRow}>
                  <Text style={styles.cardTitle}>Proof of work</Text>
                  <View style={[styles.reqPill, proofPhotos.length > 0 && styles.reqPillOk]}>
                    <Text style={[styles.reqPillText, proofPhotos.length > 0 && styles.reqPillTextOk]}>
                      {proofPhotos.length > 0 ? 'Photo added' : 'Photo required'}
                    </Text>
                  </View>
                </View>
                <PhotoPicker
                  paths={proofPhotos}
                  onChange={setProofPhotos}
                  ruleId={ruleId}
                  dueDate={dueDate}
                  max={3}
                  disabled={savingProof}
                />
                <View>
                  <Text style={styles.proofLabel}>Remarks or observations (optional)</Text>
                  <TextInput
                    style={styles.proofInput}
                    value={proofNote}
                    onChangeText={setProofNote}
                    placeholder="What did you find or do?"
                    placeholderTextColor={colors.textMuted}
                    multiline
                    textAlignVertical="top"
                    editable={!savingProof}
                  />
                </View>
              </View>
            ) : (
              <>
                {Array.isArray(log?.photo_paths) && log.photo_paths.length > 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>Proof of work</Text>
                    <PhotoStrip paths={log.photo_paths} title={equipment?.name || 'Equipment'} />
                  </View>
                ) : null}
                {log?.notes && log.result !== 'issue' ? (
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>Remarks</Text>
                    <Text style={styles.body}>{log.notes}</Text>
                  </View>
                ) : null}
              </>
            )}

            {issuesLoading || issues.length > 0 ? (
            <View style={styles.card}>
              <View style={styles.cardTitleRow}>
                <Text style={styles.cardTitle}>Reported issues</Text>
                <Text style={styles.muted}>{issues.length}</Text>
              </View>
              {issuesLoading ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                issues.map((i) => (
                  <View key={i.id} style={styles.issueItem}>
                    <View style={styles.issueTop}>
                      <IssueStatusChip status={i.status} />
                      <Text style={styles.issueDate}>{new Date(i.reported_at).toLocaleString()}</Text>
                    </View>
                    <Text style={styles.issueText}>{i.description}</Text>
                    {i.remarks ? <Text style={styles.issueRemarks}>Remarks: {i.remarks}</Text> : null}
                    <PhotoStrip paths={i.photo_paths} title={equipment?.name || 'Equipment'} />
                    {i.admin_remarks ? (
                      <Text style={styles.adminRemarks}>Admin: {i.admin_remarks}</Text>
                    ) : null}
                  </View>
                ))
              )}
            </View>
            ) : null}

          </ScrollView>

          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            {reportLocked ? (
              <Text style={styles.lockedText}>This day's report was already submitted, so changes are closed.</Text>
            ) : (
              <>
                <TouchableOpacity
                  style={[
                    styles.doneBtn,
                    (savingProof || proofPhotos.length === 0 || (isChecked && !proofDirty)) && styles.doneBtnOff,
                  ]}
                  onPress={handleSaveProof}
                  disabled={savingProof || proofPhotos.length === 0 || (isChecked && !proofDirty)}
                  activeOpacity={0.85}
                  {...a11yRole('button')}
                >
                  {savingProof ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name={isChecked ? 'save-outline' : 'checkmark-circle-outline'} size={20} color={colors.white} />
                      <Text style={styles.doneBtnText}>
                        {isChecked ? (proofDirty ? 'Save changes' : 'Saved') : 'Mark as done'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
                {!isChecked && proofPhotos.length === 0 ? (
                  <Text style={styles.proofHint}>Add a photo to mark this task done.</Text>
                ) : null}
              <View style={styles.footerRow}>
                <TouchableOpacity
                  style={styles.issueBtn}
                  onPress={() => navigation.navigate('WorkerReportIssue', { ruleId, dueDate })}
                  activeOpacity={0.85}
                  {...a11yRole('button')}
                >
                  <Ionicons name="alert-circle-outline" size={20} color="#92400E" />
                  <Text style={styles.issueBtnText}>Report Issue</Text>
                </TouchableOpacity>
                {panelActivity ? (
                  <TouchableOpacity
                    style={[styles.savePanelsBtn, (!panelsDirty || savingPanels) && styles.savePanelsBtnOff]}
                    onPress={handleSavePanels}
                    disabled={!panelsDirty || savingPanels}
                    activeOpacity={0.85}
                    {...a11yRole('button')}
                  >
                    {savingPanels ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={styles.savePanelsText}>{panelsDirty ? 'Save panels' : 'Panels saved'}</Text>
                    )}
                  </TouchableOpacity>
                ) : null}
              </View>
              </>
            )}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  reqPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: '#FEF3C7' },
  reqPillOk: { backgroundColor: '#D1FAE5' },
  reqPillText: { fontSize: 12, fontWeight: '700', color: '#92400E' },
  reqPillTextOk: { color: '#047857' },
  proofLabel: { fontSize: 13, fontWeight: '700', color: colors.dark, marginBottom: 6 },
  proofInput: {
    minHeight: 84,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: colors.dark,
    backgroundColor: '#F8FAFC',
  },
  doneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    borderRadius: 14,
    backgroundColor: '#2563A6',
    marginBottom: 10,
  },
  doneBtnOff: { backgroundColor: colors.textMuted, opacity: 0.55 },
  doneBtnText: { color: colors.white, fontSize: 16, fontWeight: '800' },
  proofHint: { fontSize: 12, color: colors.textSecondary, textAlign: 'center', marginTop: -4, marginBottom: 10 },
  sheet: {
    backgroundColor: colors.white,
    borderRadius: 28,
    padding: 20,
    gap: 10,
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  sheetTitle: { flex: 1, fontSize: 22, fontWeight: '800', color: colors.dark, lineHeight: 28 },
  sheetDesc: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
  label: { fontSize: 12, color: colors.textMuted, fontWeight: '600', marginTop: 6 },
  groupPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  groupDot: { width: 8, height: 8, borderRadius: 4 },
  groupPillText: { fontSize: 13, fontWeight: '700', color: colors.dark },
  datesRow: { flexDirection: 'row', gap: 12 },
  dateLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  dateText: { fontSize: 14, fontWeight: '700', color: colors.dark },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: colors.dark },
  sectionCount: { fontSize: 12, fontWeight: '700', color: '#1D4ED8', backgroundColor: '#EFF6FF', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  teammateNote: { marginTop: 10, fontSize: 12, fontWeight: '600', color: '#1E3A8A' },
  panelBox: { backgroundColor: '#F8FAFC', borderRadius: 18, padding: 10 },
  footerRow: { flexDirection: 'row', gap: 10 },
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: colors.dark,
    fontSize: 17,
    fontWeight: '800',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 16, gap: 12 },
  hero: {
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    alignItems: 'center',
    gap: 8,
  },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.primaryVeryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, textAlign: 'center', letterSpacing: 0.4 },
  title: { fontSize: 20, fontWeight: '800', color: colors.dark, textAlign: 'center' },
  card: {
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 12,
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: colors.dark },
  savePanelsBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#142D4E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePanelsBtnOff: { backgroundColor: colors.textMuted, opacity: 0.6 },
  savePanelsText: { color: colors.white, fontSize: 15, fontWeight: '700' },
  cardTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  infoIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.primaryVeryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600' },
  infoValue: { fontSize: 14, color: colors.dark, fontWeight: '600', marginTop: 1 },
  body: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
  muted: { fontSize: 13, color: colors.textMuted },
  issueItem: {
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: 12,
    gap: 6,
  },
  issueTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  issueDate: { fontSize: 11, color: colors.textMuted },
  issueText: { fontSize: 14, color: colors.dark, lineHeight: 20 },
  issueRemarks: { fontSize: 13, color: colors.textSecondary },
  adminRemarks: { fontSize: 13, color: colors.primaryDark, fontWeight: '600' },
  note: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.primaryVeryLight,
    borderRadius: 10,
    padding: 12,
    alignItems: 'flex-start',
  },
  noteText: { flex: 1, fontSize: 12, color: colors.primaryDark, lineHeight: 17 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  issueBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  issueBtnText: { fontSize: 15, fontWeight: '800', color: '#92400E' },
  lockedText: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
});
