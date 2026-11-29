import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';

// Searchable dropdown for choosing an equipment group.
// Groups are listed under their system heading (A, B, C, D) so a long list stays easy to scan.
export default function GroupPicker({ groups = [], categories = [], value, onChange, placeholder = 'Select a group' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const selected = groups.find((g) => g.id === value) || null;
  const selectedCat = selected ? catById.get(selected.category_id) : null;

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = groups.filter(
      (g) => !q || String(g.name || '').toLowerCase().includes(q) || String(g.item_no).includes(q)
    );
    return [...categories]
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
      .map((cat) => ({
        cat,
        items: matches
          .filter((g) => g.category_id === cat.id)
          .sort((a, b) => (a.item_no || 0) - (b.item_no || 0)),
      }))
      .filter((s) => s.items.length > 0);
  }, [groups, categories, query]);

  const pick = (id) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };

  return (
    <View>
      <TouchableOpacity
        style={[styles.field, open && styles.fieldOpen]}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Choose equipment group"
      >
        <View style={{ flex: 1 }}>
          {selected ? (
            <>
              <Text style={styles.value} numberOfLines={1}>
                {selected.item_no}. {selected.name}
              </Text>
              {selectedCat ? (
                <Text style={styles.sub} numberOfLines={1}>
                  System {selectedCat.code} · {selectedCat.name}
                </Text>
              ) : null}
            </>
          ) : (
            <Text style={styles.placeholder}>{placeholder}</Text>
          )}
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
      </TouchableOpacity>

      {open ? (
        <View style={styles.panel}>
          <View style={styles.searchRow}>
            <Ionicons name="search" size={16} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search groups..."
              placeholderTextColor={colors.textMuted}
              value={query}
              onChangeText={setQuery}
              autoFocus
            />
            {query ? (
              <TouchableOpacity onPress={() => setQuery('')}>
                <Ionicons name="close-circle" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <ScrollView style={styles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {sections.length === 0 ? (
              <Text style={styles.empty}>No groups match "{query}".</Text>
            ) : (
              sections.map(({ cat, items }) => (
                <View key={cat.id}>
                  <Text style={styles.heading}>
                    {cat.code}. {String(cat.name).toUpperCase()}
                  </Text>
                  {items.map((g) => {
                    const isSel = g.id === value;
                    return (
                      <TouchableOpacity
                        key={g.id}
                        style={[styles.option, isSel && styles.optionSelected]}
                        onPress={() => pick(g.id)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.optionNo, isSel && styles.optionTextSelected]}>{g.item_no}</Text>
                        <Text style={[styles.optionText, isSel && styles.optionTextSelected]} numberOfLines={1}>
                          {g.name}
                        </Text>
                        {isSel ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))
            )}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    gap: 8,
  },
  fieldOpen: { borderColor: colors.primary },
  value: { fontSize: 14, fontWeight: '600', color: colors.dark },
  sub: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
  placeholder: { fontSize: 14, color: colors.textMuted },
  panel: {
    marginTop: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 40,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    backgroundColor: colors.background,
  },
  searchInput: { flex: 1, fontSize: 13, color: colors.dark },
  list: { maxHeight: 260 },
  heading: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: colors.textSecondary,
    backgroundColor: '#EEF3F8',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  optionSelected: { backgroundColor: colors.primaryVeryLight },
  optionNo: { width: 24, fontSize: 12, fontWeight: '700', color: colors.textMuted },
  optionText: { flex: 1, fontSize: 13, color: colors.dark },
  optionTextSelected: { color: colors.primaryDark, fontWeight: '700' },
  empty: { padding: 14, fontSize: 13, color: colors.textSecondary },
});
