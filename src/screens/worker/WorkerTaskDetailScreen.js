import React, { useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import {
  fetchScheduleRules,
  fetchTaskLogs,
  fetchGroupDailyReports,
  fetchIssues,
} from '../../lib/dataService';
import { getTaskState, applyReportStatus } from '../../utils/taskStatus';
import { formatDate } from '../../utils/schedule';
import { formatDisplayDate } from '../../utils/dateFormat';
import TaskStatusChip from '../../components/TaskStatusChip';
import FrequencyBadge from '../../components/FrequencyBadge';
import IssueStatusChip from '../../components/IssueStatusChip';
import PhotoStrip from '../../components/PhotoStrip';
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

  const { groups, groupByUser } = useWorkerGroups();
  const myGroupId = user?.id ? groupByUser[user.id] : null;
  const myGroup = myGroupId ? groups.find((g) => g.id === myGroupId) : null;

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

  const goBack = () => {
    if (navigation?.canGoBack?.()) navigation.goBack();
    else navigation?.navigate?.('WorkerRoot');
  };

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
      <TouchableOpacity style={styles.backBtn} onPress={goBack} {...a11yRole('button')} accessibilityLabel="Go back">
        <Ionicons name="chevron-back" size={22} color={colors.white} />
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
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 110 + insets.bottom }]}>
            <View style={styles.hero}>
              <View style={styles.heroIcon}>
                <Ionicons name="construct-outline" size={26} color={colors.primary} />
              </View>
              {location ? <Text style={styles.eyebrow}>{location}</Text> : null}
              <Text style={styles.title}>{equipment?.name || 'Equipment'}</Text>
              <TaskStatusChip status={state} />
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Task information</Text>
              <InfoRow icon="calendar-outline" label="Scheduled date" value={formatDisplayDate(dueDate)} />
              <InfoRow icon="people-outline" label="Assigned group" value={myGroup?.name || rule.worker_group?.name || 'Unassigned'} />
              <View style={styles.infoRow}>
                <View style={styles.infoIcon}>
                  <Ionicons name="repeat-outline" size={18} color={colors.primaryDark} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.infoLabel}>Frequency</Text>
                  <View style={{ marginTop: 3, alignSelf: 'flex-start' }}>
                    <FrequencyBadge freq={rule.frequency} size="small" />
                  </View>
                </View>
              </View>
              {equipment?.unit_count > 1 ? (
                <InfoRow icon="layers-outline" label="Units" value={`${equipment.unit_count}`} />
              ) : null}
            </View>

            {rule.notes ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Instructions</Text>
                <Text style={styles.body}>{rule.notes}</Text>
              </View>
            ) : null}

            {log?.notes && log.result !== 'issue' ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Remarks</Text>
                <Text style={styles.body}>{log.notes}</Text>
              </View>
            ) : null}

            <View style={styles.card}>
              <View style={styles.cardTitleRow}>
                <Text style={styles.cardTitle}>Reported issues</Text>
                <Text style={styles.muted}>{issues.length}</Text>
              </View>
              {issuesLoading ? (
                <ActivityIndicator color={colors.primary} />
              ) : issues.length === 0 ? (
                <Text style={styles.muted}>No issues reported for this task.</Text>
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

            <View style={styles.note}>
              <Ionicons name="information-circle-outline" size={18} color={colors.primaryDark} />
              <Text style={styles.noteText}>
                Reporting an issue does not mark the task as completed. Tick the task on the Today list when the work is done.
              </Text>
            </View>
          </ScrollView>

          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            {reportLocked ? (
              <Text style={styles.lockedText}>This day's report was already submitted, so new issues can't be added.</Text>
            ) : (
              <TouchableOpacity
                style={styles.issueBtn}
                onPress={() => navigation.navigate('WorkerReportIssue', { ruleId, dueDate })}
                activeOpacity={0.85}
                {...a11yRole('button')}
              >
                <Ionicons name="alert-circle-outline" size={20} color="#92400E" />
                <Text style={styles.issueBtnText}>Report Issue</Text>
              </TouchableOpacity>
            )}
          </View>
        </>
      )}
    </View>
  );
}

function InfoRow({ icon, label, value }) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={18} color={colors.primaryDark} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.darkSurface,
    paddingHorizontal: 12,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: colors.white, fontSize: 17, fontWeight: '700' },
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  issueBtnText: { fontSize: 15, fontWeight: '800', color: '#92400E' },
  lockedText: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
});
