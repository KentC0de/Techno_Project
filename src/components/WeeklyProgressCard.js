import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors } from '../theme';

const LINE = '#4A9BF0';
const DOT = '#8EC5FF';
const H = 96; // plot height
const DAY = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

// Home: tasks done each day of this week as a line chart with dots (plain Views, no chart library).
export default function WeeklyProgressCard({ daily = [], done = 0, total = 0, inReview = 0, rangeLabel = '' }) {
  const [w, setW] = useState(0);
  const n = daily.length;
  const max = Math.max(1, ...daily.map((d) => d.done));
  const padX = 8;
  const pts = daily.map((d, i) => ({
    x: padX + (n > 1 ? (i / (n - 1)) * Math.max(0, w - padX * 2) : 0),
    y: 8 + (1 - d.done / max) * (H - 16),
  }));

  return (
    <View style={styles.card}>
      <Text style={styles.title}>This week</Text>
      {rangeLabel ? <Text style={styles.sub}>{rangeLabel}</Text> : null}

      <View style={styles.plot} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {[0, 0.5, 1].map((g) => (
          <View key={g} style={[styles.grid, { top: 8 + g * (H - 16) }]} />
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
                  top: (a.y + p.y) / 2 - 1.25,
                  width: len,
                  height: 2.5,
                  borderRadius: 2,
                  backgroundColor: LINE,
                  transform: [{ rotate: `${ang}rad` }],
                }}
              />
            );
          })}
        {w > 0 &&
          pts.map((p, i) => (
            <View key={`d${i}`} style={[styles.dot, { left: p.x - 4.5, top: p.y - 4.5 }]} />
          ))}
      </View>
      <View style={styles.xRow}>
        {daily.map((d, i) => (
          <Text key={d.date} style={[styles.x, d.isToday && styles.xToday]}>
            {DAY[i] || ''}
          </Text>
        ))}
      </View>

      <Text style={styles.big}>
        {done}/{total} <Text style={styles.bigSub}>tasks done</Text>
      </Text>
      {inReview > 0 ? <Text style={styles.foot}>{inReview} in review</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  title: { fontSize: 14, fontWeight: '800', color: colors.dark },
  sub: { fontSize: 11, color: colors.textSecondary, marginTop: 2, marginBottom: 10 },
  plot: { height: H, position: 'relative' },
  grid: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#EEF2F7' },
  dot: {
    position: 'absolute',
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: DOT,
    borderWidth: 1.5,
    borderColor: LINE,
  },
  xRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  x: { fontSize: 9, color: colors.textSecondary, width: 18, textAlign: 'center' },
  xToday: { color: colors.dark, fontWeight: '800' },
  big: { fontSize: 15, fontWeight: '800', color: colors.dark, marginTop: 12 },
  bigSub: { fontSize: 12, fontWeight: '500', color: colors.textSecondary },
  foot: { fontSize: 11, color: '#1C5089', fontWeight: '700', marginTop: 2 },
});
