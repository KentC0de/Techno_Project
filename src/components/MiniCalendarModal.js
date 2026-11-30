import React, { useEffect, useMemo, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';
import { MONTHS_LONG, toDateStr } from '../utils/dateFormat';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Small month calendar in a modal. Dates are YYYY-MM-DD strings.
export default function MiniCalendarModal({ visible, value, onSelect, onClose, minDate = null, maxDate = null }) {
  const todayStr = useMemo(() => {
    const n = new Date();
    return toDateStr(n.getFullYear(), n.getMonth() + 1, n.getDate());
  }, []);

  const base = value || todayStr;
  const [viewY, setViewY] = useState(Number(base.slice(0, 4)));
  const [viewM, setViewM] = useState(Number(base.slice(5, 7))); // 1-12

  useEffect(() => {
    if (visible) {
      const b = value || todayStr;
      setViewY(Number(b.slice(0, 4)));
      setViewM(Number(b.slice(5, 7)));
    }
  }, [visible, value, todayStr]);

  const cells = useMemo(() => {
    const first = new Date(viewY, viewM - 1, 1);
    const lead = (first.getDay() + 6) % 7; // Monday first
    const daysInMonth = new Date(viewY, viewM, 0).getDate();
    const out = [];
    for (let i = 0; i < lead; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) out.push(toDateStr(viewY, viewM, d));
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [viewY, viewM]);

  const shiftMonth = (dir) => {
    let m = viewM + dir;
    let y = viewY;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    setViewM(m);
    setViewY(y);
  };

  const disabled = (ds) => (minDate && ds < minDate) || (maxDate && ds > maxDate);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={styles.card}>
          <View style={styles.header}>
            <TouchableOpacity style={styles.navBtn} onPress={() => shiftMonth(-1)} accessibilityLabel="Previous month">
              <Ionicons name="chevron-back" size={20} color={colors.dark} />
            </TouchableOpacity>
            <Text style={styles.title}>{MONTHS_LONG[viewM - 1]} {viewY}</Text>
            <TouchableOpacity style={styles.navBtn} onPress={() => shiftMonth(1)} accessibilityLabel="Next month">
              <Ionicons name="chevron-forward" size={20} color={colors.dark} />
            </TouchableOpacity>
          </View>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((w) => (
              <Text key={w} style={styles.weekday}>{w}</Text>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((ds, i) => {
              if (!ds) return <View key={`e${i}`} style={styles.cell} />;
              const isSel = ds === value;
              const isToday = ds === todayStr;
              const off = disabled(ds);
              return (
                <TouchableOpacity
                  key={ds}
                  style={styles.cell}
                  disabled={off}
                  onPress={() => {
                    onSelect(ds);
                    onClose();
                  }}
                  activeOpacity={0.7}
                >
                  <View style={[styles.dayBubble, isSel && styles.dayBubbleSel, !isSel && isToday && styles.dayBubbleToday]}>
                    <Text style={[styles.dayText, isSel && styles.dayTextSel, off && styles.dayTextOff]}>
                      {Number(ds.slice(8, 10))}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.footer}>
            <TouchableOpacity
              onPress={() => {
                if (!disabled(todayStr)) {
                  onSelect(todayStr);
                  onClose();
                }
              }}
            >
              <Text style={styles.footerLink}>Today</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.footerClose}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 360, backgroundColor: colors.white, borderRadius: 16, padding: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  title: { fontSize: 16, fontWeight: '800', color: colors.dark },
  navBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#EEF3F9', alignItems: 'center', justifyContent: 'center' },
  weekRow: { flexDirection: 'row', marginBottom: 4 },
  weekday: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '700', color: colors.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center' },
  dayBubble: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dayBubbleSel: { backgroundColor: '#142D4E' },
  dayBubbleToday: { borderWidth: 1.5, borderColor: '#142D4E' },
  dayText: { fontSize: 14, fontWeight: '600', color: colors.dark },
  dayTextSel: { color: '#FFFFFF', fontWeight: '800' },
  dayTextOff: { color: '#CBD5E1' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.borderLight },
  footerLink: { fontSize: 14, fontWeight: '700', color: colors.primary },
  footerClose: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
});
