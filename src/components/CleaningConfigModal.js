import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Modal, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACTIVITIES, activityLabel } from '../lib/siteMapService';
import { colors } from '../theme';

function Field({ label, value, onChangeText, placeholder, keyboardType, width }) {
  return (
    <View style={[styles.field, width ? { width } : styles.fieldFlex]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        keyboardType={keyboardType}
        accessibilityLabel={label}
      />
    </View>
  );
}

function buildCycleDrafts(count, saved) {
  return Array.from({ length: count }, (_, i) => {
    const s = saved.find((c) => c.cycle_no === i + 1);
    return { cycle_no: i + 1, name: s?.name || '', start_date: s?.start_date || '', end_date: s?.end_date || '' };
  });
}

// Remounted (key) whenever the activity changes, so state starts from the saved values.
function ConfigForm({ activity, target, savedCycles, onSave, saving, error }) {
  const [cyclesPerYear, setCyclesPerYear] = useState(String(target?.cycles_per_year ?? ''));
  const [rounds, setRounds] = useState(String(target?.rounds_per_cycle ?? ''));
  const [quota, setQuota] = useState(String(target?.target_per_round ?? ''));
  const [confirmed, setConfirmed] = useState(Boolean(target?.confirmed));
  const [drafts, setDrafts] = useState(() => buildCycleDrafts(Number(target?.cycles_per_year) || 0, savedCycles));

  const count = Math.min(Math.max(parseInt(cyclesPerYear, 10) || 0, 0), 12);
  const rows = Array.from({ length: count }, (_, i) => drafts.find((d) => d.cycle_no === i + 1) || { cycle_no: i + 1, name: '', start_date: '', end_date: '' });

  const patchCycle = (no, key, value) =>
    setDrafts((prev) => {
      const exists = prev.some((d) => d.cycle_no === no);
      const base = exists ? prev : [...prev, { cycle_no: no, name: '', start_date: '', end_date: '' }];
      return base.map((d) => (d.cycle_no === no ? { ...d, [key]: value } : d));
    });

  return (
    <View>
      <Text style={styles.sectionTitle}>Quota</Text>
      <View style={styles.fieldRow}>
        <Field label="Cycles per year" value={cyclesPerYear} onChangeText={setCyclesPerYear} keyboardType="number-pad" />
        <Field label="Rounds per cycle" value={rounds} onChangeText={setRounds} keyboardType="number-pad" />
        <Field label="Quota per round" value={quota} onChangeText={setQuota} keyboardType="number-pad" />
      </View>
      <TouchableOpacity style={styles.checkRow} onPress={() => setConfirmed((v) => !v)} accessibilityLabel="Quota confirmed by the engineers">
        <Ionicons name={confirmed ? 'checkbox' : 'square-outline'} size={22} color={confirmed ? colors.primary : colors.textMuted} />
        <Text style={styles.checkText}>Confirmed by the site engineers</Text>
      </TouchableOpacity>

      <Text style={styles.sectionTitle}>Cycle schedule</Text>
      {rows.length === 0 ? <Text style={styles.muted}>Enter the number of cycles first.</Text> : null}
      {rows.map((c) => (
        <View key={c.cycle_no} style={styles.cycleRow}>
          <Text style={styles.cycleNo}>Cycle {c.cycle_no}</Text>
          <Field label="Name (optional)" value={c.name} onChangeText={(v) => patchCycle(c.cycle_no, 'name', v)} placeholder="e.g. Dec - Feb" />
          <Field label="Start" value={c.start_date} onChangeText={(v) => patchCycle(c.cycle_no, 'start_date', v)} placeholder="YYYY-MM-DD" width={140} />
          <Field label="End" value={c.end_date} onChangeText={(v) => patchCycle(c.cycle_no, 'end_date', v)} placeholder="YYYY-MM-DD" width={140} />
        </View>
      ))}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <TouchableOpacity
        style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
        disabled={saving}
        onPress={() => onSave({ target: { cycles_per_year: cyclesPerYear, rounds_per_cycle: rounds, target_per_round: quota, confirmed }, cycles: rows })}
        accessibilityLabel={`Save ${activityLabel(activity)} settings`}
      >
        <Text style={styles.saveText}>{saving ? 'Saving...' : `Save ${activityLabel(activity)}`}</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function CleaningConfigModal({ visible, onClose, targets, cycles, onSave, saving, error }) {
  const [activity, setActivity] = useState(ACTIVITIES[0].value);
  const target = (targets || []).find((t) => t.activity === activity);
  const saved = (cycles || []).filter((c) => c.activity === activity);
  const formKey = `${activity}-${target ? 1 : 0}-${saved.length}-${visible ? 1 : 0}`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.flex}>
              <Text style={styles.title}>Cleaning cycle settings</Text>
              <Text style={styles.subtitle}>Quota figures are preliminary until confirmed. Changes are logged.</Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={24} color={colors.dark} />
            </TouchableOpacity>
          </View>
          <View style={styles.tabs}>
            {ACTIVITIES.map((a) => (
              <TouchableOpacity key={a.value} style={[styles.tab, activity === a.value && styles.tabOn]} onPress={() => setActivity(a.value)} accessibilityLabel={a.label}>
                <Text style={[styles.tabText, activity === a.value && styles.tabTextOn]}>{a.short}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <ScrollView style={styles.body}>
            <ConfigForm key={formKey} activity={activity} target={target} savedCycles={saved} onSave={(payload) => onSave({ activity, ...payload })} saving={saving} error={error} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 760, maxHeight: '90%', backgroundColor: colors.white, borderRadius: 14, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'flex-start', padding: 20, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  title: { fontSize: 18, fontWeight: '600', color: colors.dark },
  subtitle: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingTop: 14 },
  tab: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  tabOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  tabTextOn: { color: colors.white },
  body: { padding: 20 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: colors.dark, letterSpacing: 0.5, marginTop: 8, marginBottom: 10, textTransform: 'uppercase' },
  fieldRow: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  field: { marginBottom: 10 },
  fieldFlex: { flexGrow: 1, flexBasis: 160 },
  fieldLabel: { fontSize: 12, color: colors.textSecondary, marginBottom: 4 },
  input: { minHeight: 40, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, fontSize: 14, color: colors.dark, backgroundColor: colors.white },
  checkRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  checkText: { fontSize: 14, color: colors.dark, marginLeft: 8 },
  cycleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.borderLight },
  cycleNo: { width: 64, fontSize: 14, fontWeight: '600', color: colors.dark, paddingBottom: 18 },
  muted: { fontSize: 14, color: colors.textMuted },
  error: { fontSize: 13, color: colors.danger, marginTop: 8 },
  saveBtn: { minHeight: 44, borderRadius: 8, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 16, marginBottom: 8 },
  saveBtnDisabled: { opacity: 0.6 },
  saveText: { fontSize: 14, fontWeight: '600', color: colors.white },
});
