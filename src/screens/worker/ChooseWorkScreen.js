import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Platform,
  StatusBar as RNStatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import {
  fetchCategories,
  fetchGroups,
  fetchEquipment,
  fetchScheduleRules,
  fetchTaskLogs,
  getSavedWorkerSelection,
  saveWorkerSelection,
} from '../../lib/dataService';
import {
  formatDate,
  getWorkWeek,
  buildDueTasks,
  computePerformance,
} from '../../utils/schedule';
import FrequencyBadge from '../../components/FrequencyBadge';
import FilterButton from '../../components/FilterButton';
import Pagination from '../../components/Pagination';
import { colors } from '../../theme';

export default function ChooseWorkScreen({ navigation, route }) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets?.top || 0,
    Platform.OS === 'android' ? (RNStatusBar.currentHeight || 0) : 0
  );

  const [categories, setCategories] = useState([]);
  const [selectedCatId, setSelectedCatId] = useState(null);
  const [selectedArea, setSelectedArea] = useState('All');
  const [loading, setLoading] = useState(true);

  const [rules, setRules] = useState([]);
  const [logs, setLogs] = useState([]);
  const [groups, setGroups] = useState([]);
  const [equipmentList, setEquipmentList] = useState([]);

  // Equipment reference: search, filters and pagination
  const EQ_PAGE_SIZE = 8;
  const [eqSearch, setEqSearch] = useState('');
  const [eqGroupFilter, setEqGroupFilter] = useState('all');
  const [eqFreqFilter, setEqFreqFilter] = useState('all');
  const [eqPage, setEqPage] = useState(1);

  const todayStr = formatDate(new Date());
  const workWeek = useMemo(() => getWorkWeek(todayStr), [todayStr]);

  const categoryIcons = {
    A: 'hardware-chip-outline',
    B: 'sunny-outline',
    C: 'flash-outline',
    D: 'build-outline',
  };

  useEffect(() => {
    async function loadInitial() {
      try {
        setLoading(true);
        const [cats, saved] = await Promise.all([
          fetchCategories(),
          getSavedWorkerSelection(user?.id),
        ]);
        setCategories(cats);

        if (saved && saved.categoryId) {
          setSelectedCatId(saved.categoryId);
          setSelectedArea(saved.area || 'All');
        } else if (cats.length > 0) {
          setSelectedCatId(cats[0].id);
        }
      } catch (err) {
        if (__DEV__) console.log('Error loading systems:', err);
      } finally {
        setLoading(false);
      }
    }
    loadInitial();
  }, [user?.id]);

  // Fetch groups and equipment reference for the selected system
  useEffect(() => {
    if (!selectedCatId) return;

    async function loadSystemDetails() {
      try {
        const [grps, eq, rls, lgs] = await Promise.all([
          fetchGroups(selectedCatId),
          fetchEquipment({ activeOnly: true }),
          fetchScheduleRules({ categoryId: selectedCatId }),
          fetchTaskLogs(workWeek.start, workWeek.end),
        ]);
        setGroups(grps);
        setRules(rls);
        setLogs(lgs);

        // Filter equipment belonging to groups of this category
        const grpIds = new Set(grps.map((g) => g.id));
        const filteredEq = eq.filter((item) => grpIds.has(item.group_id));
        setEquipmentList(filteredEq);
      } catch (err) {
        if (__DEV__) console.log('Error loading system details:', err);
      }
    }

    loadSystemDetails();
  }, [selectedCatId, workWeek.start, workWeek.end]);

  const selectedCategory = categories.find((c) => c.id === selectedCatId);
  const isPVField = selectedCategory?.code === 'B';

  // Compute tasks for this week to show weekly overview
  const weekTasks = useMemo(() => {
    if (rules.length === 0) return [];
    return buildDueTasks(rules, logs, workWeek.start, workWeek.end);
  }, [rules, logs, workWeek.start, workWeek.end]);

  // Today tasks for the selected category
  const todayTasks = useMemo(() => {
    return weekTasks.filter((t) => {
      const matchDate = t.due_date === todayStr;
      const matchArea = !isPVField || selectedArea === 'All' || t.equipment?.area === selectedArea;
      return matchDate && matchArea;
    });
  }, [weekTasks, todayStr, isPVField, selectedArea]);

  const todayPerf = computePerformance(todayTasks);

  // Equipment reference list (filtered, then paged)
  const filteredEquipment = useMemo(() => {
    const q = eqSearch.trim().toLowerCase();
    const groupOrder = new Map(groups.map((g) => [g.id, g.item_no || 0]));
    return equipmentList
      .filter((e) => {
        if (eqGroupFilter !== 'all' && e.group_id !== eqGroupFilter) return false;
        if (eqFreqFilter !== 'all' && !(e.default_freq || ['d']).includes(eqFreqFilter)) return false;
        if (!q) return true;
        return (
          String(e.name || '').toLowerCase().includes(q) ||
          String(e.area || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ga = groupOrder.get(a.group_id) || 0;
        const gb = groupOrder.get(b.group_id) || 0;
        if (ga !== gb) return ga - gb;
        return String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true });
      });
  }, [equipmentList, groups, eqSearch, eqGroupFilter, eqFreqFilter]);

  useEffect(() => {
    setEqPage(1);
  }, [eqSearch, eqGroupFilter, eqFreqFilter, selectedCatId]);

  // A different system has different groups: reset the group filter
  useEffect(() => {
    setEqGroupFilter('all');
  }, [selectedCatId]);

  const pagedEquipmentByGroup = useMemo(() => {
    const start = (eqPage - 1) * EQ_PAGE_SIZE;
    const slice = filteredEquipment.slice(start, start + EQ_PAGE_SIZE);
    const out = [];
    for (const grp of groups) {
      const items = slice.filter((e) => e.group_id === grp.id);
      if (items.length > 0) out.push({ group: grp, items });
    }
    return out;
  }, [filteredEquipment, groups, eqPage]);

  const eqFilterSections = useMemo(
    () => [
      {
        key: 'group',
        label: 'Equipment group',
        options: [{ value: 'all', label: 'All groups' }, ...groups.map((g) => ({ value: g.id, label: g.name }))],
      },
      {
        key: 'freq',
        label: 'Frequency',
        options: [
          { value: 'all', label: 'All' },
          { value: 'd', label: 'd - Daily' },
          { value: 'w', label: 'w - Weekly' },
          { value: 'M', label: 'M - Monthly' },
          { value: 'Q', label: 'Q - Quarterly' },
          { value: 'SA', label: 'SA - Semi-annual' },
        ],
      },
    ],
    [groups]
  );

  const handleSelectCategory = async (cat) => {
    setSelectedCatId(cat.id);
    const newArea = cat.code === 'B' ? selectedArea : 'All';
    await saveWorkerSelection(
      {
        categoryId: cat.id,
        categoryName: cat.name,
        area: newArea,
      },
      user?.id
    );
  };

  const handleSelectArea = async (area) => {
    setSelectedArea(area);
    if (selectedCategory) {
      await saveWorkerSelection(
        {
          categoryId: selectedCategory.id,
          categoryName: selectedCategory.name,
          area,
        },
        user?.id
      );
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {/* Slim Header */}
      <View style={[styles.topBar, { paddingTop: topInset + 6, height: topInset + 52 }]}>
        <View style={styles.topBarLeft}>
          <View style={styles.sunLogo}>
            <Ionicons name="sunny" size={16} color={colors.white} />
          </View>
          <Text style={styles.topBarTitle}>My System</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionHeader}>SELECT YOUR SYSTEM</Text>

        {/* Compact 2 x 2 system picker */}
        <View style={styles.systemsGrid}>
          {categories.map((cat) => {
            const isSelected = cat.id === selectedCatId;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[styles.systemChip, isSelected && styles.systemChipActive]}
                onPress={() => handleSelectCategory(cat)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                <View style={[styles.systemBadge, isSelected && styles.systemBadgeActive]}>
                  <Text style={[styles.systemBadgeText, isSelected && styles.systemBadgeTextActive]}>{cat.code}</Text>
                </View>
                <Text style={[styles.systemChipName, isSelected && styles.systemChipNameActive]} numberOfLines={2}>
                  {cat.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Area Selection (PV Field Area) */}
        {isPVField && (
          <View style={styles.areaSection}>
            <Text style={styles.sectionHeader}>PV FIELD SUB-AREA</Text>
            <View style={styles.areaPillsRow}>
              {['Area 1', 'Area 2', 'Area 3', 'All'].map((areaName) => {
                const isActive = selectedArea === areaName;
                return (
                  <TouchableOpacity
                    key={areaName}
                    style={[styles.areaPill, isActive && styles.areaPillActive]}
                    onPress={() => handleSelectArea(areaName)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.areaPillText, isActive && styles.areaPillTextActive]}>
                      {areaName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* Today's assigned work */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryTop}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.summaryTitle}>Today's Assigned Work</Text>
              <Text style={styles.summarySub} numberOfLines={1}>
                {selectedCategory?.name || 'Selected System'}
                {isPVField ? ` • ${selectedArea}` : ''}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.viewTasksBtn}
              onPress={() => navigation.navigate('WorkerTodayTab')}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={styles.viewTasksBtnText}>View Tasks</Text>
              <Ionicons name="arrow-forward" size={14} color={colors.white} />
            </TouchableOpacity>
          </View>

          <View style={styles.statRow}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{todayPerf.totalCount}</Text>
              <Text style={styles.statLabel}>Tasks</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statBox}>
              <Text style={[styles.statVal, { color: '#15803D' }]}>{todayPerf.completedCount}</Text>
              <Text style={styles.statLabel}>Done</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{Math.max(0, todayPerf.totalCount - todayPerf.completedCount)}</Text>
              <Text style={styles.statLabel}>Left</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{todayPerf.rate}%</Text>
              <Text style={styles.statLabel}>Progress</Text>
            </View>
          </View>

          <View style={styles.summaryTrack}>
            <View style={[styles.summaryFill, { width: `${todayPerf.rate}%` }]} />
          </View>
        </View>

        {/* Equipment reference: search + filter + pagination */}
        <View style={styles.equipmentSection}>
          <View style={styles.refHeaderRow}>
            <Text style={[styles.sectionHeader, { marginBottom: 0, flex: 1 }]}>
              SYSTEM EQUIPMENT REFERENCE ({filteredEquipment.length})
            </Text>
          </View>

          <View style={styles.refToolbar}>
            <View style={styles.refSearch}>
              <Ionicons name="search" size={16} color={colors.textMuted} />
              <TextInput
                style={styles.refSearchInput}
                placeholder="Search equipment..."
                placeholderTextColor={colors.textMuted}
                value={eqSearch}
                onChangeText={setEqSearch}
              />
              {eqSearch ? (
                <TouchableOpacity onPress={() => setEqSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close-circle" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
            <FilterButton
              sections={eqFilterSections}
              value={{ group: eqGroupFilter, freq: eqFreqFilter }}
              onChange={(v) => {
                setEqGroupFilter(v.group ?? 'all');
                setEqFreqFilter(v.freq ?? 'all');
              }}
              resultCount={filteredEquipment.length}
              resultLabel="equipment"
              showChips={false}
              compact
            />
          </View>

          {pagedEquipmentByGroup.length === 0 ? (
            <View style={styles.refEmpty}>
              <Ionicons name="search-outline" size={28} color={colors.textMuted} />
              <Text style={styles.refEmptyText}>No equipment matches.</Text>
            </View>
          ) : (
            pagedEquipmentByGroup.map(({ group: grp, items }) => (
              <View key={grp.id} style={styles.groupCard}>
                <Text style={styles.groupCardTitle}>{grp.name}</Text>
                {items.map((eq, i) => (
                  <View key={eq.id} style={[styles.eqItem, i === items.length - 1 && { borderBottomWidth: 0 }]}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.eqName} numberOfLines={2}>{eq.name}</Text>
                      {eq.area ? <Text style={styles.eqArea}>{eq.area}</Text> : null}
                    </View>
                    <View style={styles.freqRow}>
                      {(eq.default_freq || ['d']).map((f) => (
                        <FrequencyBadge key={f} freq={f} size="small" />
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            ))
          )}

          {filteredEquipment.length > EQ_PAGE_SIZE ? (
            <Pagination
              currentPage={eqPage}
              totalItems={filteredEquipment.length}
              pageSize={EQ_PAGE_SIZE}
              onPageChange={setEqPage}
            />
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  topBar: {
    backgroundColor: colors.dark,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#262626',
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sunLogo: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.white,
  },
  topBarSubtitle: {
    fontSize: 12,
    color: colors.primaryLight,
    fontWeight: '500',
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.darkMuted,
    marginBottom: 12,
    letterSpacing: 0.5,
  },
  systemsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  systemChip: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  systemChipActive: {
    backgroundColor: '#142D4E',
    borderColor: '#142D4E',
  },
  systemBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#EEF3F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  systemBadgeActive: { backgroundColor: 'rgba(255,255,255,0.18)' },
  systemBadgeText: { fontSize: 13, fontWeight: '800', color: '#142D4E' },
  systemBadgeTextActive: { color: '#FFFFFF' },
  systemChipName: { flex: 1, fontSize: 12, fontWeight: '700', color: colors.dark, lineHeight: 15 },
  systemChipNameActive: { color: '#FFFFFF' },
  areaSection: {
    marginBottom: 20,
  },
  areaPillsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  areaPill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  areaPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  areaPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  areaPillTextActive: {
    color: colors.white,
    fontWeight: '700',
  },
  summaryCard: {
    backgroundColor: colors.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  summaryTitle: { fontSize: 15, fontWeight: '800', color: colors.dark },
  summarySub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  viewTasksBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#142D4E',
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 10,
  },
  viewTasksBtnText: { color: colors.white, fontSize: 12, fontWeight: '700' },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#F5F8FC',
  },
  statBox: { flex: 1, alignItems: 'center' },
  statVal: { fontSize: 18, fontWeight: '800', color: colors.dark },
  statLabel: { fontSize: 11, fontWeight: '600', color: colors.textSecondary, marginTop: 2 },
  statDivider: { width: 1, height: 24, backgroundColor: colors.border },
  summaryTrack: { height: 6, borderRadius: 3, backgroundColor: '#E2E8F0', marginTop: 12, overflow: 'hidden' },
  summaryFill: { height: 6, borderRadius: 3, backgroundColor: '#2563A6' },
  refHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  refToolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12, zIndex: 100 },
  refSearch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  refSearchInput: { flex: 1, fontSize: 13, color: colors.dark, paddingVertical: 0 },
  refEmpty: { alignItems: 'center', gap: 6, paddingVertical: 24 },
  refEmptyText: { fontSize: 13, color: colors.textSecondary },
  equipmentSection: {
    marginBottom: 20,
  },
  groupCard: {
    backgroundColor: colors.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  groupCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.dark,
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    paddingBottom: 6,
  },
  eqItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  eqName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.dark,
  },
  eqArea: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
  },
  freqRow: {
    flexDirection: 'row',
    gap: 4,
  },
});
