import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import { useToast } from '../../components/feedback';
import { fetchScheduleRules, createTaskIssue } from '../../lib/dataService';
import { removeTaskPhoto } from '../../lib/taskPhotos';
import { formatDisplayDate } from '../../utils/dateFormat';
import { formatDate, parseDate, addDays, expandRuleDueDates } from '../../utils/schedule';
import PhotoPicker from '../../components/PhotoPicker';
import { a11yRole } from '../../utils/a11y';
import { colors } from '../../theme';

// Issue form: description (required), photo (optional), remarks (optional).
// The issue is saved on its own and linked to the task and the group's daily report.
export default function WorkerReportIssueScreen({ navigation, route }) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const toast = useToast();
  // Opened from a task: the task and date are fixed. Opened from the Issues menu: the worker picks them here.
  const fixedRuleId = route?.params?.ruleId || null;
  const fixedDueDate = route?.params?.dueDate || null;
  const picking = !fixedRuleId;
  const [pickedRuleId, setPickedRuleId] = useState(null);
  const [pickedDate, setPickedDate] = useState(fixedDueDate || formatDate(new Date()));
  const ruleId = picking ? pickedRuleId : fixedRuleId;
  const dueDate = picking ? pickedDate : fixedDueDate;

  const { groups, groupByUser } = useWorkerGroups();
  const myGroupId = user?.id ? groupByUser[user.id] : null;
  const myGroup = myGroupId ? groups.find((g) => g.id === myGroupId) : null;

  const { data: rules = [] } = useQuery({
    queryKey: ['schedule_rules', user?.id],
    queryFn: () => fetchScheduleRules(),
    enabled: !!user?.id,
    staleTime: 15 * 1000,
  });
  const rule = useMemo(() => rules.find((r) => r.id === ruleId) || null, [rules, ruleId]);

  // Tasks of my group that are due on the chosen date
  const dayTasks = useMemo(() => {
    if (!picking || !myGroupId) return [];
    return rules
      .filter((r) => r.worker_group_id === myGroupId)
      .filter((r) => {
        try {
          return expandRuleDueDates(r, pickedDate, pickedDate).includes(pickedDate);
        } catch (_) {
          return false;
        }
      })
      .sort((a, b) => String(a.equipment?.name || '').localeCompare(String(b.equipment?.name || '')));
  }, [picking, rules, myGroupId, pickedDate]);
  const equipment = rule?.equipment || null;
  const location = [equipment?.group?.name, equipment?.area].filter(Boolean).join(' • ');

  const [description, setDescription] = useState('');
  const [remarks, setRemarks] = useState('');
  const [photos, setPhotos] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const goBack = () => {
    if (navigation?.canGoBack?.()) navigation.goBack();
    else navigation?.navigate?.('WorkerRoot');
  };

  // Photos uploaded but never submitted should not stay in storage
  const discardPhotos = async () => {
    const list = photos;
    setPhotos([]);
    for (const p of list) {
      try {
        await removeTaskPhoto(p);
      } catch (_) {}
    }
  };

  const handleCancel = async () => {
    if (submitting) return;
    await discardPhotos();
    goBack();
  };

  // Photos are stored under the task and date, so changing either one removes them
  const pickTask = async (id) => {
    if (submitting || id === pickedRuleId) return;
    if (photos.length) await discardPhotos();
    setPickedRuleId(id);
    if (error) setError('');
  };
  const changeDate = async (days) => {
    if (submitting) return;
    if (photos.length) await discardPhotos();
    setPickedRuleId(null);
    setPickedDate(formatDate(addDays(parseDate(pickedDate), days)));
  };

  const handleSubmit = async () => {
    if (submitting) return; // no double submit
    if (!description.trim()) {
      setError('Please describe the issue.');
      return;
    }
    if (!ruleId || !dueDate) {
      setError(picking ? 'Please choose the task this issue is about.' : 'This task could not be found. Go back and try again.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await createTaskIssue({
        ruleId,
        dueDate,
        groupId: myGroupId || rule?.worker_group_id || null,
        description,
        remarks,
        photoPaths: photos,
      });
      ['task_issues', 'daily_report_detail', 'daily_reports', 'issues'].forEach((k) =>
        queryClient.invalidateQueries({ queryKey: [k] })
      );
      toast.success('Issue reported. The task status was not changed.');
      goBack();
    } catch (err) {
      setError(err?.message || 'Could not submit the issue. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity style={styles.backBtn} onPress={handleCancel} {...a11yRole('button')} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={colors.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Report an Issue</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 120 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        {picking ? (
          <View style={styles.pickCard}>
            <Text style={styles.label}>
              Date <Text style={styles.required}>Required</Text>
            </Text>
            <View style={styles.dateRow}>
              <TouchableOpacity style={styles.dateBtn} onPress={() => changeDate(-1)} {...a11yRole('button')} accessibilityLabel="Previous day">
                <Ionicons name="chevron-back" size={18} color={colors.dark} />
              </TouchableOpacity>
              <Text style={styles.dateText}>{formatDisplayDate(pickedDate)}</Text>
              <TouchableOpacity style={styles.dateBtn} onPress={() => changeDate(1)} {...a11yRole('button')} accessibilityLabel="Next day">
                <Ionicons name="chevron-forward" size={18} color={colors.dark} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.label, { marginTop: 14 }]}>
              Task <Text style={styles.required}>Required</Text>
            </Text>
            {!myGroupId ? (
              <Text style={styles.pickEmpty}>You are not in a worker group yet, so there are no tasks to choose.</Text>
            ) : dayTasks.length === 0 ? (
              <Text style={styles.pickEmpty}>No tasks of your group are due on this date. Try another date.</Text>
            ) : (
              <View style={styles.pickList}>
                {dayTasks.map((r) => {
                  const on = r.id === pickedRuleId;
                  const place = [r.equipment?.group?.name, r.equipment?.area].filter(Boolean).join(' \u2022 ');
                  return (
                    <TouchableOpacity
                      key={r.id}
                      style={[styles.pickRow, on && styles.pickRowOn]}
                      onPress={() => pickTask(r.id)}
                      activeOpacity={0.8}
                      {...a11yRole('button')}
                      accessibilityState={{ selected: on }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.pickName} numberOfLines={2}>{r.equipment?.name || 'Task'}</Text>
                        {place ? <Text style={styles.pickSub} numberOfLines={1}>{place}</Text> : null}
                      </View>
                      <Ionicons
                        name={on ? 'radio-button-on' : 'radio-button-off'}
                        size={22}
                        color={on ? '#142D4E' : colors.textMuted}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}

        {!picking || rule ? (
          <>
        <View style={styles.taskCard}>
          <View style={styles.taskIcon}>
            <Ionicons name="alert-circle-outline" size={22} color="#B45309" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.taskName} numberOfLines={2}>{equipment?.name || 'Task'}</Text>
            {location ? <Text style={styles.taskSub}>{location}</Text> : null}
          </View>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Date</Text>
            <Text style={styles.metaValue}>{dueDate ? formatDisplayDate(dueDate) : '-'}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Group</Text>
            <Text style={styles.metaValue} numberOfLines={1}>{myGroup?.name || '-'}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Status</Text>
            <Text style={[styles.metaValue, { color: '#B45309' }]}>Open</Text>
          </View>
        </View>
          </>
        ) : null}

        <Text style={styles.label}>
          Issue description <Text style={styles.required}>Required</Text>
        </Text>
        <TextInput
          style={[styles.input, styles.inputTall]}
          value={description}
          onChangeText={(v) => {
            setDescription(v);
            if (error) setError('');
          }}
          placeholder="Describe what you observed..."
          placeholderTextColor={colors.textMuted}
          multiline
          editable={!submitting}
        />

        <Text style={styles.label}>
          Photo <Text style={styles.optional}>Optional, up to 3</Text>
        </Text>
        {!ruleId || !dueDate ? (
          <Text style={styles.pickEmpty}>Choose a task first to add photos.</Text>
        ) : (
          <PhotoPicker paths={photos} onChange={setPhotos} ruleId={ruleId} dueDate={dueDate} disabled={submitting} />
        )}

        <Text style={styles.label}>
          Additional remarks <Text style={styles.optional}>Optional</Text>
        </Text>
        <TextInput
          style={[styles.input, styles.inputMid]}
          value={remarks}
          onChangeText={setRemarks}
          placeholder="Add any other relevant information..."
          placeholderTextColor={colors.textMuted}
          multiline
          editable={!submitting}
        />

        <View style={styles.note}>
          <Ionicons name="information-circle-outline" size={18} color={colors.primaryDark} />
          <Text style={styles.noteText}>
            This does not mark the task as completed. The issue stays open until the admin reviews it.
          </Text>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={16} color="#B91C1C" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <TouchableOpacity
          style={[styles.submitBtn, (!description.trim() || !ruleId || submitting) && styles.submitBtnOff]}
          onPress={handleSubmit}
          disabled={!description.trim() || !ruleId || submitting}
          activeOpacity={0.85}
          {...a11yRole('button')}
        >
          {submitting ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={styles.submitText}>Submit Issue</Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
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
  content: { padding: 16, gap: 10 },
  taskCard: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  taskIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskName: { fontSize: 15, fontWeight: '800', color: colors.dark },
  taskSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  metaRow: {
    flexDirection: 'row',
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  metaCell: { flex: 1 },
  metaLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600' },
  metaValue: { fontSize: 13, color: colors.dark, fontWeight: '700', marginTop: 2 },
  label: { fontSize: 13, fontWeight: '800', color: colors.dark, marginTop: 8 },
  pickCard: { backgroundColor: colors.white, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 14 },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  dateBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#EEF3F9', alignItems: 'center', justifyContent: 'center' },
  dateText: { fontSize: 15, fontWeight: '800', color: colors.dark },
  pickEmpty: { fontSize: 13, color: colors.textSecondary, marginTop: 6 },
  pickList: { gap: 8, marginTop: 8 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#F8FAFC',
  },
  pickRowOn: { borderColor: '#142D4E', backgroundColor: '#EFF6FF' },
  pickName: { fontSize: 14, fontWeight: '700', color: colors.dark },
  pickSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  required: { color: '#B91C1C', fontSize: 11, fontWeight: '700' },
  optional: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: colors.dark,
    textAlignVertical: 'top',
  },
  inputTall: { minHeight: 120 },
  inputMid: { minHeight: 80 },
  note: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.primaryVeryLight,
    borderRadius: 10,
    padding: 12,
    alignItems: 'flex-start',
    marginTop: 6,
  },
  noteText: { flex: 1, fontSize: 12, color: colors.primaryDark, lineHeight: 17 },
  errorBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    backgroundColor: colors.dangerLight,
    borderRadius: 10,
    padding: 10,
  },
  errorText: { flex: 1, fontSize: 13, color: '#B91C1C', fontWeight: '600' },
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
  submitBtn: {
    height: 48,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnOff: { opacity: 0.45 },
  submitText: { color: colors.white, fontSize: 15, fontWeight: '800' },
});
