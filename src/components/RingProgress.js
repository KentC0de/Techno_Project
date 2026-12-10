import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors } from '../theme';

const SEGMENTS = 72;

// Donut progress ring built from plain Views (works on phone and web, no extra library).
export default function RingProgress({
  percent = 0,
  size = 96,
  thickness = 11,
  color = '#142D4E',
  track = '#DDE5EF',
  label = null,
}) {
  const pct = Math.max(0, Math.min(100, percent));
  const lit = Math.round((pct / 100) * SEGMENTS);
  const segW = Math.max(3, (Math.PI * (size - thickness)) / SEGMENTS - 0.6);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {Array.from({ length: SEGMENTS }).map((_, i) => (
        <View
          key={i}
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: size,
            height: size,
            alignItems: 'center',
            transform: [{ rotate: `${(360 / SEGMENTS) * i}deg` }],
          }}
        >
          <View
            style={{
              width: segW,
              height: thickness,
              borderRadius: segW / 2,
              backgroundColor: i < lit ? color : track,
            }}
          />
        </View>
      ))}
      <Text style={styles.value}>{label != null ? label : `${pct}%`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  value: { fontSize: 17, fontWeight: '800', color: colors.dark },
});
