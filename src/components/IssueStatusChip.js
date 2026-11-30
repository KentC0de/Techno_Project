import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ISSUE_STATUS_META } from '../lib/dataService';

const TONES = {
  amber: { bg: '#FEF3C7', border: '#F59E0B', text: '#92400E' },
  blue: { bg: '#EAF2FA', border: '#2563A6', text: '#1C5089' },
  green: { bg: '#E8F6EE', border: '#2E9B64', text: '#1F7A4D' },
};

// Small pill for an issue status: Open / In progress / Resolved.
export default function IssueStatusChip({ status = 'open' }) {
  const meta = ISSUE_STATUS_META[status] || ISSUE_STATUS_META.open;
  const tone = TONES[meta.tone] || TONES.amber;
  return (
    <View style={[styles.chip, { backgroundColor: tone.bg, borderColor: tone.border }]}>
      <Text style={[styles.text, { color: tone.text }]}>{meta.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  text: { fontSize: 11, fontWeight: '700' },
});
