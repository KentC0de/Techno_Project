import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { colors } from '../theme';

const LINE = '#4A9BF0';
const DOT = '#8EC5FF';
const H = 150; // plot height
const DAY = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function Toggle({ value, onChange }) {
  return (
    <View style={styles.toggle}>
      {[
        { key: 'daily', label: 'Daily' },
        { key: 'weekly', label: 'Weekly' },
      ].map((o) => {
        const on = value === o.key;
        return (
          <TouchableOpacity
            key={o.key}
            style={[styles.toggleBtn, on && styles.toggleBtnOn]}
            onPress={() => onChange(o.key)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
          >
            <Text style={[styles.toggleText, on && styles.toggleTextOn]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// Home: tasks done, switchable between today (daily) and this week (line chart, plain Views, no chart library).
export default function WeeklyProgressCard({
  daily = [],
  done = 0,
  total = 0,
  inReview = 0,
  rangeLabel = '',
  today = null, // { done, total, approved, inReview, checked, todo }
  todayLabel = '',
}) {
  const [mode, setMode] = useState('weekly');
  const [w, setW] = useState(0);
  const n = daily.length;
  const max = Math.max(1, ...daily.map((d) => d.done));
  const padX = 14;
  const pts = daily.map((d, i) => ({
    x: padX + (n > 1 ? (i / (n - 1)) * Math.max(0, w - padX * 2) : 0),
    y: 12 + (1 - d.done / max) * (H - 24),
  }));

  const t = today || { done: 0, total: 0, approved: 0, inReview: 0, checked: 0, todo: 0 };
  const dayPct = t.total > 0 ? Math.min(100, Math.round((t.done / t.total) * 100)) : 0;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Tasks done</Text>
          <Text style={styles.sub}>{mode === 'daily' ? todayLabel : rangeLabel}</Text>
        </View>
        <Toggle value={mode} onChange={setMode} />
      </View>

      {mode === 'weekly' ? (
        <>
          <View style={styles.plot} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
            {[0, 0.5, 1].map((g) => (
              <View key={g} style={[styles.grid, { top: 12 + g * (H - 24) }]} />
            ))}
            {w > 0 &&
              pts.slice(1).map((p, i) => {
                const a = pts[i];
                const len = Math.hypot(p.x - a.x, p.y - a.y);
                const ang = Math.atan2(p.y - a.y, p.x - a.x);
                return (
                  <View
                    key={`s${i}`}
                    style={{
                      position: 'absolute',
                      left: (a.x + p.x) / 2 - len / 2,
                      top: (a.y + p.y) / 2 - 1.5,
                      width: len,
                      height: 3,
                      borderRadius: 2,
                      backgroundColor: LINE,
                      transform: [{ rotate: `${ang}rad` }],
                    }}
                  />
                );
              })}
            {w > 0 &&
              pts.map((p, i) => (
                <View key={`d${i}`} style={[styles.dot, { left: p.x - 5.5, top: p.y - 5.5 }]} />
              ))}
          </View>
          <View style={styles.xRow}>
            {w > 0 &&
              daily.map((d, i) => (
                <Text
                  key={d.date}
                  style={[styles.x, d.isToday && styles.xToday, { left: (pts[i]?.x || 0) - 14 }]}
                >
                  {DAY[i] || ''}
                </Text>
              ))}
          </View>

          <Text style={styles.big}>
            {done}/{total} <Text style={styles.bigSub}>tasks done this week</Text>
          </Text>
          {inReview > 0 ? <Text style={styles.foot}>{inReview} in review</Text> : null}
        </>
      ) : (
        <>
          <Text style={styles.big}>
            {t.done}/{t.total} <Text style={styles.bigSub}>tasks done today</Text>
          </Text>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${dayPct}%` }]} />
          </View>
          <Text style={styles.pct}>{dayPct}% complete</Text>

          <View style={styles.statRow}>
            {[
              { label: 'Approved', value: t.approved, color: '#047857', bg: '#ECFDF5' },
              { label: 'In review', value: t.inReview, color: '#1C5089', bg: '#EFF6FF' },
              { label: 'Checked', value: t.checked, color: '#475569', bg: '#F1F5F9' },
              { label: 'To do', value: t.todo, color: '#B45309', bg: '#FFF7E6' },
            ].map((s) => (
              <View key={s.label} style={[styles.stat, { backgroundColor: s.bg }]}>
                <Text style={[styles.statValue, { color: s.color }]}>{s.value}</Text>
                <Text style={styles.statLabel}>{s.label}</Text>
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  title: { fontSize: 16, fontWeight: '800', color: colors.dark },
  sub: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  toggle: { flexDirection: 'row', backgroundColor: '#EEF3F9', borderRadius: 12, padding: 3 },
  toggleBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 9 },
  toggleBtnOn: { backgroundColor: '#142D4E' },
  toggleText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  toggleTextOn: { color: '#FFFFFF' },
  plot: { height: H, position: 'relative' },
  grid: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#EEF2F7' },
  dot: {
    position: 'absolute',
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: DOT,
    borderWidth: 2,
    borderColor: LINE,
  },
  xRow: { height: 18, marginTop: 6, position: 'relative' },
  x: { position: 'absolute', width: 28, fontSize: 10, color: colors.textSecondary, textAlign: 'center' },
  xToday: { color: colors.dark, fontWeight: '800' },
  big: { fontSize: 18, fontWeight: '800', color: colors.dark, marginTop: 12 },
  bigSub: { fontSize: 12, fontWeight: '500', color: colors.textSecondary },
  foot: { fontSize: 11, color: '#1C5089', fontWeight: '700', marginTop: 2 },
  track: { height: 14, borderRadius: 7, backgroundColor: '#EEF3F9', overflow: 'hidden', marginTop: 12 },
  fill: { height: 14, borderRadius: 7, backgroundColor: '#2E9B64' },
  pct: { fontSize: 11, color: colors.textSecondary, marginTop: 6 },
  statRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  stat: { flex: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  statValue: { fontSize: 18, fontWeight: '800' },
  statLabel: { fontSize: 10, fontWeight: '600', color: colors.textSecondary, marginTop: 2 },
});
