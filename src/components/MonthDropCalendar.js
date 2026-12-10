import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Animated, Easing, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';
import { MONTHS_LONG, toDateStr } from '../utils/dateFormat';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HEADER_H = 44;
const WEEKDAY_H = 24;
const ROW_H = 40;
const FOOTER_H = 44;

// Full month calendar that slides down / up (animated). Shown only while `expanded` is true.
export default function MonthDropCalendar({ expanded, value, onSelect, onClose }) {
  const todayStr = useMemo(() => {
    const n = new Date();
    return toDateStr(n.getFullYear(), n.getMonth() + 1, n.getDate());
  }, []);

  const base = value || todayStr;
  const [viewY, setViewY] = useState(Number(base.slice(0, 4)));
  const [viewM, setViewM] = useState(Number(base.slice(5, 7)));
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (expanded) {
      const b = value || todayStr;
      setViewY(Number(b.slice(0, 4)));
      setViewM(Number(b.slice(5, 7)));
    }
    Animated.timing(anim, {
      toValue: expanded ? 1 : 0,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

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

  const rows = cells.length / 7;
  const selRow = useMemo(() => {
    const idx = cells.indexOf(value);
    return idx < 0 ? -1 : Math.floor(idx / 7);
  }, [cells, value]);
  const fullHeight = HEADER_H + WEEKDAY_H + rows * ROW_H + FOOTER_H + 8;
  const height = anim.interpolate({ inputRange: [0, 1], outputRange: [0, fullHeight] });

  const shiftMonth = (dir) => {
    let m = viewM + dir;
    let y = viewY;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    setViewM(m);
    setViewY(y);
  };

  return (
    <Animated.View
      style={[styles.wrap, { height, opacity: anim }]}
      pointerEvents={expanded ? 'auto' : 'none'}
    >
      <View style={styles.header}>
        <TouchableOpacity style={styles.navBtn} onPress={() => shiftMonth(-1)} accessibilityLabel="Previous month">
          <Ionicons name="chevron-back" size={18} color={colors.dark} />
        </TouchableOpacity>
        <Text style={styles.title}>{MONTHS_LONG[viewM - 1]} {viewY}</Text>
        <TouchableOpacity style={styles.navBtn} onPress={() => shiftMonth(1)} accessibilityLabel="Next month">
          <Ionicons name="chevron-forward" size={18} color={colors.dark} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityLabel="Hide full calendar">
          <Ionicons name="chevron-up" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <View style={styles.weekRow}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={styles.weekday}>{w}</Text>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map((ds, i) => {
          const inSelWeek = selRow >= 0 && Math.floor(i / 7) === selRow;
          if (!ds) return <View key={`e${i}`} style={[styles.cell, inSelWeek && styles.cellWeek]} />;
          const isSel = ds === value;
          const isToday = ds === todayStr;
          return (
            <TouchableOpacity
              key={ds}
              style={[styles.cell, inSelWeek && styles.cellWeek]}
              activeOpacity={0.7}
              onPress={() => {
                onSelect(ds);
                onClose();
              }}
            >
              <View style={[styles.bubble, isSel && styles.bubbleSel, !isSel && isToday && styles.bubbleToday]}>
                <Text style={[styles.dayText, isSel && styles.dayTextSel]}>{Number(ds.slice(8, 10))}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.footer}>
        <TouchableOpacity
          onPress={() => {
            onSelect(todayStr);
            onClose();
          }}
        >
          <Text style={styles.footerLink}>Today</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onClose}>
          <Text style={styles.footerClose}>Close</Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', paddingHorizontal: 6 },
  header: { height: HEADER_H, flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '800', color: colors.dark },
  closeBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#142D4E', alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  navBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#EEF3F9', alignItems: 'center', justifyContent: 'center' },
  weekRow: { height: WEEKDAY_H, flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '700', color: colors.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: ROW_H, alignItems: 'center', justifyContent: 'center' },
  cellWeek: { backgroundColor: '#EEF3F9' },
  bubble: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  bubbleSel: { backgroundColor: '#142D4E' },
  bubbleToday: { borderWidth: 1.5, borderColor: '#142D4E' },
  dayText: { fontSize: 14, fontWeight: '600', color: colors.dark },
  dayTextSel: { color: '#FFFFFF', fontWeight: '800' },
  footer: {
    height: FOOTER_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingHorizontal: 4,
  },
  footerLink: { fontSize: 14, fontWeight: '700', color: colors.primary },
  footerClose: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
});
