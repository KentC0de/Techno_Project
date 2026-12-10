import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { fetchSiteMapCells } from '../lib/siteMapService';
import { colors } from '../theme';

// Site map of ONE area for the worker app. Same look as the admin Site Map, but the cell size
// follows the screen width, so it fits any phone without sideways scrolling.
const ROW_LABEL_W = 24;
const GAP = 3;
const MAX_CELL_W = 56;
const MIN_CELL_W = 26;
const CELL_H = 34;

export default function PanelPicker({ area, selectedIds, onChange, disabled, lockedIds = [], lockedLabel = 'Saved by teammate' }) {
  const [width, setWidth] = useState(0);
  const cellsQ = useQuery({ queryKey: ['site_map_cells'], queryFn: fetchSiteMapCells, staleTime: 10 * 60 * 1000 });

  const { rows, cols } = useMemo(() => {
    const areaCells = (cellsQ.data || []).filter((c) => c.area === area);
    if (!areaCells.length) return { rows: [], cols: 0 };
    const minCol = Math.min(...areaCells.map((c) => c.col_no));
    const maxCol = Math.max(...areaCells.map((c) => c.col_no));
    const byRow = {};
    areaCells.forEach((c) => { (byRow[c.row_no] = byRow[c.row_no] || []).push(c); });
    const list = Object.keys(byRow)
      .map(Number)
      .sort((a, b) => a - b)
      .map((rowNo) => {
        const items = [];
        let col = minCol;
        byRow[rowNo].sort((a, b) => a.col_no - b.col_no).forEach((c) => {
          while (col < c.col_no) { items.push({ gap: true, key: `${rowNo}-g-${col}` }); col += 1; }
          items.push(c);
          col = c.col_no + 1;
        });
        return { rowNo, items };
      });
    return { rows: list, cols: maxCol - minCol + 1 };
  }, [cellsQ.data, area]);

  const selected = useMemo(() => new Set(selectedIds || []), [selectedIds]);
  const locked = useMemo(() => new Set(lockedIds || []), [lockedIds]);
  const usable = Math.max(width - ROW_LABEL_W, 0);
  const cellW = cols > 0 && usable > 0
    ? Math.max(Math.min(Math.floor((usable - GAP * cols) / cols), MAX_CELL_W), MIN_CELL_W)
    : MAX_CELL_W;
  const fontSize = cellW < 34 ? 10 : 11;

  const toggle = (id) => {
    if (disabled || locked.has(id)) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };

  const areaIds = useMemo(
    () => rows.flatMap((r) => r.items.filter((c) => !c.gap && !locked.has(c.id)).map((c) => c.id)),
    [rows, locked]
  );
  const allSelected = areaIds.length > 0 && areaIds.every((id) => selected.has(id));

  if (cellsQ.isLoading) return <ActivityIndicator color={colors.primary} />;
  if (!rows.length) return <Text style={styles.muted}>No panel layout is loaded for {area} yet.</Text>;

  return (
    <View onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
      <View style={styles.topRow}>
        <Text style={styles.count}>
          {selected.size} panel{selected.size === 1 ? '' : 's'} selected
          {locked.size > 0 ? `  \u2022  ${locked.size} by teammates` : ''}
        </Text>
        {!disabled ? (
          <TouchableOpacity
            onPress={() => onChange(allSelected ? [] : areaIds)}
            accessibilityRole="button"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.link}>{allSelected ? 'Clear all' : `Select all ${area}`}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.titleRow}>
        <Text style={styles.areaTitle}>{area.toUpperCase()}</Text>
      </View>

      {rows.map((row) => (
        <View key={row.rowNo} style={styles.gridRow}>
          <Text style={styles.rowNo}>{row.rowNo}</Text>
          {row.items.map((c) => {
            if (c.gap) return <View key={c.key} style={{ width: cellW + GAP, height: CELL_H }} />;
            const theirs = locked.has(c.id);
            const on = !theirs && selected.has(c.id);
            return (
              <TouchableOpacity
                key={c.id}
                activeOpacity={0.8}
                disabled={disabled || theirs}
                onPress={() => toggle(c.id)}
                style={[
                  styles.cell,
                  { width: cellW, height: CELL_H, marginRight: GAP },
                  on && styles.cellOn,
                  theirs && styles.cellTheirs,
                ]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on || theirs, disabled: !!disabled || theirs }}
                accessibilityLabel={`${c.label}${theirs ? `, ${lockedLabel}` : on ? ', selected' : ''}`}
              >
                <Text
                  style={[styles.cellText, { fontSize }, on && styles.cellTextOn, theirs && styles.cellTextTheirs]}
                  numberOfLines={1}
                >
                  {String(c.label).replace(/^A\d-/, '')}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}

      <View style={styles.legend}>
        <View style={[styles.legendDot, styles.cellOn]} />
        <Text style={styles.legendText}>Yours</Text>
        {locked.size > 0 ? (
          <>
            <View style={[styles.legendDot, styles.cellTheirs]} />
            <Text style={styles.legendText}>Teammates</Text>
          </>
        ) : null}
        <View style={[styles.legendDot, styles.legendOff]} />
        <Text style={styles.legendText}>Not selected</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: 13, color: colors.textMuted },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  count: { fontSize: 13, fontWeight: '700', color: colors.dark },
  link: { fontSize: 13, fontWeight: '700', color: colors.primary },
  titleRow: { marginLeft: ROW_LABEL_W, marginBottom: 6 },
  areaTitle: { fontSize: 12, fontWeight: '700', color: colors.dark, letterSpacing: 0.8 },
  gridRow: { flexDirection: 'row', alignItems: 'center', marginBottom: GAP },
  rowNo: { width: ROW_LABEL_W, fontSize: 11, color: colors.textMuted, textAlign: 'right', paddingRight: 6 },
  cell: {
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellOn: { backgroundColor: '#BBF7D0', borderColor: '#4ADE80' },
  cellTheirs: { backgroundColor: '#BFDBFE', borderColor: '#60A5FA' },
  cellTextTheirs: { color: '#1E3A8A', fontWeight: '700' },
  cellText: { color: colors.textSecondary, fontWeight: '500' },
  cellTextOn: { color: '#14532D', fontWeight: '700' },
  legend: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  legendDot: { width: 14, height: 14, borderRadius: 4, borderWidth: 1, marginRight: 6 },
  legendOff: { backgroundColor: colors.white, borderColor: colors.border },
  legendText: { fontSize: 12, color: colors.textSecondary, marginRight: 16 },
});
