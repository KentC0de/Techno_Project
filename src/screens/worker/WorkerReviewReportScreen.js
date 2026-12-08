import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, Image, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import { useAction } from '../../hooks/useAction';
import { fetchScheduleRules, fetchReportDetailData, submitDailyReport } from '../../lib/dataService';
import { formatDate, expandRuleDueDates } from '../../utils/schedule';
import { getTaskState, applyReportStatus } from '../../utils/taskStatus';
import { formatDisplayDate } from '../../utils/dateFormat';
import { useTaskPhotoUrls } from '../../lib/taskPhotos';
import IssueStatusChip from '../../components/IssueStatusChip';
import { a11yRole } from '../../utils/a11y';
import { colors } from '../../theme';

function Thumbs({ paths, onPick }) {
  const urls = useTaskPhotoUrls(paths);
  if (!urls || urls.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
      {urls.map((u, i) => (
        <TouchableOpacity key={i} onPress={() => onPick(u)} style={styles.thumb}>
          <Image source={{ uri: u }} style={{ width: '100%', height: '100%' }} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

// Review step: nothing is submitted until the worker presses "Submit Daily Group Report" here.
export default function WorkerReviewReportScreen({ navigation, route }) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const runAction = useAction();
  const todayStr = formatDate(new Date());
  const date = route?.params?.reportDate || todayStr;

  const { groups, groupByUser } = useWorkerGroups();
  const myGroupId = user?.id ? groupByUser[user.id] : null;
  const myGroup = myGroupId ? groups.find((g) => g.id === myGroupId) : null;

  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['daily_report_detail', myGroupId, date],
    queryFn: () => fetchReportDetailData({ groupId: myGroupId, date }),
    enabled: !!myGroupId,
    staleTime: 0,
  });
  const { data: rules = [] } = useQuery({
    queryKey: ['schedule_rules', 'group', myGroupId],
    queryFn: async () => (await fetchScheduleRules()).filter((r) => r.worker_group_id === myGroupId),
    enabled: !!myGroupId,
    staleTime: 30 * 1000,
  });

  const report = data?.report || null;
  const issues = data?.issues || [];
  const tasks = useMemo(
    () => applyReportStatus(data?.tasks || [], report?.status ? { [date]: report.status } : {}),
    [data?.tasks, report?.status, date]
  );
  const isDone = (t) => {
    const s = getTaskState(t.due_date, t.log, todayStr);
    return s === 'completed' || s === 'submitted' || s === 'done' || s === 'issue';
  };
  const completed = tasks.filter(isDone);
  const notCompleted = tasks.filter((t) => !isDone(t));
  const locked = report?.status === 'submitted' || report?.status === 'reviewed';
  const isReturned = report?.status === 'returned';

  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('WorkerRoot'));

  const handleSubmit = () => {
    if (submitting || locked || tasks.length === 0) return;
    const tasksAssigned =
      rules.filter((r) => expandRuleDueDates(r, date, date).length > 0).length || tasks.length;
    runAction({
      confirm: {
        title: 'Submit Daily Group Report?',
        message: `${completed.length} completed, ${notCompleted.length} not completed, ${issues.length} issue(s). You cannot change these tasks after submitting.`,
        confirmText: 'Submit',
        cancelText: 'Keep reviewing',
        tone: 'default',
        icon: 'document-text-outline',
      },
      loading: 'Submitting daily report...',
      action: async () => {
        setSubmitting(true);
        try {
          await submitDailyReport({ groupId: myGroupId, reportDate: date, tasksAssigned, note });
        } finally {
          setSubmitting(false);
        }
      },
      success: 'Daily group report submitted for admin review.',
      onSuccess: () => {
        ['daily_reports', 'daily_report_detail', 'task_logs', 'taskLogs', 'task_issues', 'submitted_reports_count'].forEach(
          (k) => queryClient.invalidateQueries({ queryKey: [k] })
        );
        goBack();
      },
    });
  };

  const row = (t) => (
    <View key={t.id} style={styles.item}>
      <Text style={styles.itemName}>{t.equipment?.name || 'Task'}</Text>
      {t.log?.notes ? <Text style={styles.itemMeta}>Note: {t.log.notes}</Text> : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity style={styles.backBtn} onPress={goBack} {...a11yRole('button')} accessibilityLabel="Back to tasks">
          <Ionicons name="chevron-back" size={22} color={colors.white} />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.headerTitle}>Review Daily Group Report</Text>
          <Text style={styles.headerSub}>{myGroup?.name || 'Group'} • {formatDisplayDate(date)}</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      {isLoading ? (
        <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.muted}>{error.message || 'Could not load the report.'}</Text>
          <TouchableOpacity onPress={() => refetch()} style={styles.retry}><Text style={{ color: colors.white, fontWeight: '700' }}>Try again</Text></TouchableOpacity>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 150 + insets.bottom }}>
            <View style={styles.kpiRow}>
              {[
                ['Assigned', tasks.length, colors.dark],
                ['Completed', completed.length, colors.primary],
                ['Pending', notCompleted.length, '#52525B'],
                ['Issues', issues.length, '#B45309'],
              ].map(([l, v, c]) => (
                <View key={l} style={styles.kpi}>
                  <Text style={[styles.kpiVal, { color: c }]}>{v}</Text>
                  <Text style={styles.kpiLabel}>{l}</Text>
                </View>
              ))}
            </View>

            {locked ? (
              <View style={styles.note}>
                <Ionicons name="lock-closed-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.noteText}>This report was already submitted and can't be changed.</Text>
              </View>
            ) : (
              <View style={styles.note}>
                <Ionicons name="information-circle-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.noteText}>
                  Check everything below. Nothing is sent until you press Submit. Go back to tick or untick tasks, or to report an issue.
                </Text>
              </View>
            )}

            <Text style={styles.section}>Completed tasks ({completed.length})</Text>
            {completed.length === 0 ? <Text style={styles.muted}>No tasks ticked yet.</Text> : completed.map(row)}

            <Text style={styles.section}>Not completed tasks ({notCompleted.length})</Text>
            {notCompleted.length === 0 ? <Text style={styles.muted}>Every task is completed.</Text> : notCompleted.map(row)}

            <Text style={styles.section}>Issues reported ({issues.length})</Text>
            {issues.length === 0 ? (
              <Text style={styles.muted}>No issues reported.</Text>
            ) : (
              issues.map((i) => (
                <View key={i.id} style={[styles.item, { borderColor: '#F59E0B' }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.itemName}>{i.rule?.equipment?.name || 'Task'}</Text>
                    <IssueStatusChip status={i.status} />
                  </View>
                  <Text style={styles.itemMeta}>{i.description}</Text>
                  {i.remarks ? <Text style={styles.itemMeta}>Remarks: {i.remarks}</Text> : null}
                  <Thumbs paths={i.photo_paths} onPick={setPhoto} />
                </View>
              ))
            )}

            {!locked ? (
              <>
                <Text style={styles.section}>Overall note (optional)</Text>
                <TextInput
                  style={styles.noteInput}
                  value={note}
                  onChangeText={setNote}
                  placeholder="Add any shift summary or remarks..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                />
              </>
            ) : null}
          </ScrollView>

          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <TouchableOpacity style={styles.backAction} onPress={goBack} disabled={submitting}>
              <Text style={styles.backActionText}>Back to tasks</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.submit, (locked || submitting || tasks.length === 0) && { opacity: 0.45 }]}
              onPress={handleSubmit}
              disabled={locked || submitting || tasks.length === 0}
              {...a11yRole('button')}
            >
              {submitting ? <ActivityIndicator color={colors.white} /> : (
                <Text style={styles.submitText}>{isReturned ? 'Resubmit Daily Group Report' : 'Submit Daily Group Report'}</Text>
              )}
            </TouchableOpacity>
          </View>
        </>
      )}

      <Modal visible={!!photo} transparent animationType="fade" onRequestClose={() => setPhoto(null)}>
        <TouchableOpacity style={styles.lightbox} activeOpacity={1} onPress={() => setPhoto(null)}>
          {photo ? <Image source={{ uri: photo }} style={{ width: '90%', height: '80%' }} resizeMode="contain" /> : null}
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { backgroundColor: colors.darkSurface, paddingHorizontal: 12, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: colors.white, fontSize: 16, fontWeight: '800' },
  headerSub: { color: '#C9DCF0', fontSize: 12, marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  muted: { fontSize: 13, color: colors.textMuted },
  retry: { backgroundColor: colors.primary, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8 },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpi: { flex: 1, backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingVertical: 12, alignItems: 'center' },
  kpiVal: { fontSize: 20, fontWeight: '800' },
  kpiLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '600', marginTop: 2 },
  note: { flexDirection: 'row', gap: 8, backgroundColor: colors.primaryVeryLight, borderRadius: 10, padding: 12, alignItems: 'flex-start' },
  noteText: { flex: 1, fontSize: 12, color: colors.primaryDark, lineHeight: 17 },
  section: { fontSize: 14, fontWeight: '800', color: colors.dark, marginTop: 6 },
  item: { backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 4 },
  itemName: { fontSize: 14, fontWeight: '700', color: colors.dark, flexShrink: 1 },
  itemMeta: { fontSize: 13, color: colors.textSecondary },
  thumb: { width: 56, height: 56, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  noteInput: { minHeight: 80, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, fontSize: 14, color: colors.dark, textAlignVertical: 'top' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  backAction: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  backActionText: { fontWeight: '700', color: colors.dark },
  submit: { height: 48, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  submitText: { color: colors.white, fontWeight: '800', fontSize: 15 },
  lightbox: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
});
