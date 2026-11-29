import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';

// Numbered pagination: "Showing 1-10 of 42", rows per page, first/prev, 1 2 3 ... 8 9 10, next/last.
// Rows per page only shows when onPageSizeChange is passed.

function buildPages(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, 2, total - 1, total, current - 1, current, current + 1]);
  const list = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out = [];
  list.forEach((p, i) => {
    if (i > 0 && p - list[i - 1] > 1) out.push('gap');
    out.push(p);
  });
  return out;
}

function IconBtn({ name, disabled, onPress, label }) {
  return (
    <TouchableOpacity
      style={[styles.iconBtn, disabled && styles.btnOff]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityLabel={label}
    >
      <Ionicons name={name} size={16} color={disabled ? colors.textMuted : colors.dark} />
    </TouchableOpacity>
  );
}

export default function Pagination({
  currentPage = 1,
  pageSize = 10,
  totalItems = 0,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  style,
}) {
  const [sizeOpen, setSizeOpen] = useState(false);
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(Math.max(currentPage, 1), totalPages);
  const startItem = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, totalItems);
  const canPrev = page > 1;
  const canNext = page < totalPages;
  const go = (p) => onPageChange && onPageChange(Math.min(Math.max(p, 1), totalPages));

  return (
    <View style={[styles.container, style]}>
      <View style={styles.left}>
        <Text style={styles.summaryText}>
          {totalItems > 0 ? `Showing ${startItem}-${endItem} of ${totalItems}` : '0 items'}
        </Text>
        {onPageSizeChange ? (
          <View style={styles.sizeWrap}>
            <Text style={styles.summaryText}>Rows per page</Text>
            <TouchableOpacity
              style={styles.sizeBtn}
              onPress={() => setSizeOpen((v) => !v)}
              activeOpacity={0.8}
              accessibilityLabel="Rows per page"
            >
              <Text style={styles.sizeText}>{pageSize}</Text>
              <Ionicons name={sizeOpen ? 'chevron-up' : 'chevron-down'} size={14} color={colors.textSecondary} />
            </TouchableOpacity>
            {sizeOpen ? (
              <View style={styles.sizeMenu}>
                {pageSizeOptions.map((n) => (
                  <TouchableOpacity
                    key={n}
                    style={[styles.sizeItem, n === pageSize && styles.sizeItemActive]}
                    onPress={() => {
                      setSizeOpen(false);
                      onPageSizeChange(n);
                    }}
                  >
                    <Text style={[styles.sizeText, n === pageSize && styles.sizeTextActive]}>{n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.right}>
        <IconBtn name="play-skip-back-outline" disabled={!canPrev} onPress={() => go(1)} label="First page" />
        <IconBtn name="chevron-back" disabled={!canPrev} onPress={() => go(page - 1)} label="Previous page" />
        {buildPages(page, totalPages).map((p, i) =>
          p === 'gap' ? (
            <Text key={`gap-${i}`} style={styles.gap}>
              ...
            </Text>
          ) : (
            <TouchableOpacity
              key={p}
              style={[styles.pageBtn, p === page && styles.pageBtnActive]}
              onPress={() => go(p)}
              activeOpacity={0.7}
              accessibilityLabel={`Page ${p}`}
            >
              <Text style={[styles.pageText, p === page && styles.pageTextActive]}>{p}</Text>
            </TouchableOpacity>
          )
        )}
        <IconBtn name="chevron-forward" disabled={!canNext} onPress={() => go(page + 1)} label="Next page" />
        <IconBtn name="play-skip-forward-outline" disabled={!canNext} onPress={() => go(totalPages)} label="Last page" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    zIndex: 5,
  },
  left: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 14 },
  right: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  summaryText: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  sizeWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, zIndex: 10 },
  sizeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  sizeText: { fontSize: 13, fontWeight: '600', color: colors.dark },
  sizeTextActive: { color: colors.primary },
  sizeMenu: {
    position: 'absolute',
    bottom: 38,
    right: 0,
    minWidth: 64,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingVertical: 4,
    ...(Platform.OS === 'web' ? { boxShadow: '0 6px 18px rgba(20,45,78,0.12)' } : { elevation: 4 }),
  },
  sizeItem: { paddingVertical: 7, paddingHorizontal: 12 },
  sizeItemActive: { backgroundColor: colors.primaryVeryLight },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
  btnOff: { backgroundColor: colors.borderLight, opacity: 0.6 },
  pageBtn: {
    minWidth: 32,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageBtnActive: { backgroundColor: colors.primaryVeryLight },
  pageText: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  pageTextActive: { fontWeight: '700', color: colors.primary },
  gap: { width: 24, textAlign: 'center', color: colors.textMuted, fontSize: 13 },
});
