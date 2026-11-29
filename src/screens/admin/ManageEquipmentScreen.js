import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Switch,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchCategories,
  fetchGroups,
  fetchEquipment,
  createEquipment,
  updateEquipment,
  createGroup,
} from '../../lib/dataService';
import Header from '../../components/Header';
import PageContainer from '../../components/PageContainer';
import FrequencyBadge from '../../components/FrequencyBadge';
import Pagination from '../../components/Pagination';
import FloatingModal from '../../components/FloatingModal';
import FilterButton from '../../components/FilterButton';
import GroupPicker from '../../components/GroupPicker';
import { useSystemFilter } from '../../context/SystemFilterContext';
import { useAction } from '../../hooks/useAction';
import { colors, layout } from '../../theme';

// Normalization helper for duplicate detection
function normalizeName(name) {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/[\u00D7\u2715]/g, 'x')
    .replace(/\s*x\s*\d+/g, '')
    .replace(/\bunit\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function ManageEquipmentScreen({ navigation }) {
  const queryClient = useQueryClient();
  const { selectedSystem, setSelectedSystem, systemOptions } = useSystemFilter();
  const runAction = useAction();
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [areaFilter, setAreaFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active'); // active | off | all
  const [showDedupeBanner, setShowDedupeBanner] = useState(true);
  const [expandDuplicates, setExpandDuplicates] = useState(false);

  // Equipment Modal (Add/Edit)
  const [eqModalVisible, setEqModalVisible] = useState(false);
  const [editingEq, setEditingEq] = useState(null);
  const [eqName, setEqName] = useState('');
  const [eqGroupId, setEqGroupId] = useState(null);
  const [eqArea, setEqArea] = useState('None');
  const [eqUnitCount, setEqUnitCount] = useState('1');
  const [eqDefaultFreq, setEqDefaultFreq] = useState(['d']);

  // Group Modal (Add)
  const [grpModalVisible, setGrpModalVisible] = useState(false);
  const [grpCatId, setGrpCatId] = useState(null);
  const [grpItemNo, setGrpItemNo] = useState('');
  const [grpName, setGrpName] = useState('');

  // 1. Categories query (reference data: 10m cache)
  const {
    data: categories = [],
    isLoading: loadingCats,
    isError: errorCats,
    refetch: refetchCats,
  } = useQuery({
    queryKey: ['categories'],
    queryFn: fetchCategories,
    staleTime: 10 * 60 * 1000,
  });

  // 2. Groups query (all groups across systems: 10m cache)
  const {
    data: allGroups = [],
    isLoading: loadingGroups,
    isError: errorGroups,
    refetch: refetchGroups,
  } = useQuery({
    queryKey: ['groups_all'],
    queryFn: () => fetchGroups(null),
    staleTime: 10 * 60 * 1000,
  });

  // 3. Equipment query (all equipment with relations: 10m cache)
  const {
    data: equipmentList = [],
    isLoading: loadingEq,
    isError: errorEq,
    refetch: refetchEq,
  } = useQuery({
    queryKey: ['equipment_all'],
    queryFn: () => fetchEquipment({ activeOnly: false, includeRelations: true }),
    staleTime: 10 * 60 * 1000,
  });

  // Keep grpCatId synced with current selected category (or first category if 'ALL')
  useEffect(() => {
    if (categories.length > 0) {
      if (selectedSystem !== 'ALL') {
        const matchingCat = categories.find((c) => c.code === selectedSystem);
        if (matchingCat) setGrpCatId(matchingCat.id);
      } else if (!grpCatId) {
        setGrpCatId(categories[0].id);
      }
    }
  }, [categories, selectedSystem, grpCatId]);

  // Mutations
  const saveEquipmentMutation = useMutation({
    mutationFn: async ({ isEditing, id, payload }) => {
      if (isEditing) {
        return updateEquipment(id, payload);
      }
      return createEquipment(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['equipment_all'] });
      queryClient.invalidateQueries({ queryKey: ['equipment'] });
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
      queryClient.invalidateQueries({ queryKey: ['taskLogs'] });
      setEqModalVisible(false);
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, is_active }) => updateEquipment(id, { is_active }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['equipment_all'] });
      queryClient.invalidateQueries({ queryKey: ['equipment'] });
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
      queryClient.invalidateQueries({ queryKey: ['taskLogs'] });
    },
  });

  const saveGroupMutation = useMutation({
    mutationFn: (newGrp) => createGroup(newGrp),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groups_all'] });
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      setGrpModalVisible(false);
      setGrpName('');
      setGrpItemNo('');
    },
  });

  const loading = loadingCats || loadingEq || loadingGroups;
  const hasQueryError = errorCats || errorEq || errorGroups;
  const eqSaving = saveEquipmentMutation.isPending;
  const grpSaving = saveGroupMutation.isPending;

  // Equipment count per category
  const countsPerCategory = useMemo(() => {
    const counts = { ALL: equipmentList.length };
    categories.forEach((cat) => {
      counts[cat.code] = 0;
    });
    equipmentList.forEach((eq) => {
      const code = eq.group?.category?.code;
      if (code && counts[code] !== undefined) {
        counts[code] += 1;
      }
    });
    return counts;
  }, [equipmentList, categories]);

  // Duplicate detection scan (Groups with same normalized name in category, Equipment with same normalized name in group)
  const duplicatesReport = useMemo(() => {
    const duplicateGroups = [];
    const duplicateEquipment = [];

    // Group-level duplicates
    const groupsByCat = {};
    allGroups.forEach((g) => {
      const catKey = g.category_id || 'unknown';
      if (!groupsByCat[catKey]) groupsByCat[catKey] = [];
      groupsByCat[catKey].push(g);
    });

    Object.values(groupsByCat).forEach((grpList) => {
      const seen = {};
      grpList.forEach((g) => {
        const norm = normalizeName(g.name);
        if (!norm) return;
        if (!seen[norm]) seen[norm] = [];
        seen[norm].push(g);
      });
      Object.entries(seen).forEach(([norm, list]) => {
        if (list.length > 1) {
          duplicateGroups.push({
            name: list[0].name,
            normalized: norm,
            items: list,
          });
        }
      });
    });

    // Equipment-level duplicates
    const eqByGroup = {};
    equipmentList.forEach((eq) => {
      const gId = eq.group_id || 'unknown';
      if (!eqByGroup[gId]) eqByGroup[gId] = [];
      eqByGroup[gId].push(eq);
    });

    Object.values(eqByGroup).forEach((eqItemList) => {
      const seen = {};
      eqItemList.forEach((e) => {
        const norm = `${normalizeName(e.name)}|${e.area || ''}`;
        if (!seen[norm]) seen[norm] = [];
        seen[norm].push(e);
      });
      Object.entries(seen).forEach(([norm, list]) => {
        if (list.length > 1) {
          duplicateEquipment.push({
            name: list[0].name,
            area: list[0].area,
            groupName: list[0].group?.name,
            items: list,
          });
        }
      });
    });

    const totalDuplicates = duplicateGroups.length + duplicateEquipment.length;
    return {
      total: totalDuplicates,
      duplicateGroups,
      duplicateEquipment,
    };
  }, [allGroups, equipmentList]);

  // Filter equipment by system, area, status and search text
  const filteredEq = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return equipmentList.filter((eq) => {
      const catCode = eq.group?.category?.code;
      // Archived equipment lives in Settings > Archive, never in this list
      if (eq.is_archived) return false;
      if (selectedSystem !== 'ALL' && catCode !== selectedSystem) return false;
      if (areaFilter !== 'all' && (eq.area || 'none') !== areaFilter) return false;
      if (statusFilter === 'active' && !eq.is_active) return false;
      if (statusFilter === 'off' && eq.is_active) return false;
      return (
        !q ||
        eq.name?.toLowerCase().includes(q) ||
        eq.group?.name?.toLowerCase().includes(q) ||
        eq.area?.toLowerCase().includes(q)
      );
    });
  }, [equipmentList, selectedSystem, areaFilter, statusFilter, searchQuery]);

  const filterSections = useMemo(
    () => [
      {
        key: 'system',
        label: 'System',
        type: 'single',
        options: systemOptions.map((opt) => ({
          value: opt.id,
          label: opt.id === 'ALL' ? 'All systems' : `${opt.code}. ${opt.label.split(' - ')[1] || opt.label}`,
        })),
      },
      {
        key: 'area',
        label: 'Area',
        type: 'single',
        options: [
          { value: 'all', label: 'All areas' },
          { value: 'Area 1', label: 'Area 1' },
          { value: 'Area 2', label: 'Area 2' },
          { value: 'Area 3', label: 'Area 3' },
          { value: 'none', label: 'No area' },
        ],
      },
      {
        key: 'status',
        label: 'Status',
        type: 'single',
        options: [
          { value: 'active', label: 'Active' },
          { value: 'off', label: 'Off (deactivated)' },
          { value: 'all', label: 'All' },
        ],
      },
    ],
    [systemOptions]
  );

  const handleFilterChange = (next) => {
    if (next.system !== undefined && next.system !== selectedSystem) setSelectedSystem(next.system);
    setAreaFilter(next.area ?? 'all');
    setStatusFilter(next.status ?? 'active');
  };

  // Group filtered equipment by group for organized display
  const pagedEq = useMemo(() => {
    const pages = Math.max(Math.ceil(filteredEq.length / pageSize), 1);
    const cur = Math.min(page, pages);
    return filteredEq.slice((cur - 1) * pageSize, cur * pageSize);
  }, [filteredEq, page, pageSize]);

  // Back to page 1 whenever the filters or search change
  useEffect(() => {
    setPage(1);
  }, [selectedSystem, areaFilter, statusFilter, searchQuery, pageSize]);

  const groupedEquipment = useMemo(() => {
    const map = new Map();
    pagedEq.forEach((eq) => {
      const grp = eq.group || { id: 'unassigned', item_no: 999, name: 'Unassigned Group' };
      const grpId = grp.id || 'unassigned';
      if (!map.has(grpId)) {
        map.set(grpId, {
          group: grp,
          items: [],
        });
      }
      map.get(grpId).items.push(eq);
    });

    // Sort by item_no
    return Array.from(map.values()).sort((a, b) => (a.group.item_no || 0) - (b.group.item_no || 0));
  }, [pagedEq]);

  // Dev diagnostic logging
  useEffect(() => {
    if (__DEV__) {
      console.log('[ManageEquipmentScreen Dev Diagnostics]', {
        totalCategories: categories.length,
        totalGroups: allGroups.length,
        totalEquipment: equipmentList.length,
        selectedSystem,
        countInSelectedSystem: countsPerCategory[selectedSystem] || 0,
        searchQuery: searchQuery || '(none)',
        filteredCount: filteredEq.length,
        groupsRendered: groupedEquipment.length,
        detectedDuplicates: duplicatesReport.total,
      });
    }
  }, [
    categories.length,
    allGroups.length,
    equipmentList.length,
    selectedSystem,
    countsPerCategory,
    searchQuery,
    filteredEq.length,
    groupedEquipment.length,
    duplicatesReport.total,
  ]);

  const openAddEquipment = () => {
    setEditingEq(null);
    setEqName('');
    const availableGroups =
      selectedSystem === 'ALL'
        ? allGroups
        : allGroups.filter((g) => {
            const cat = categories.find((c) => c.id === g.category_id);
            return cat?.code === selectedSystem;
          });
    setEqGroupId(availableGroups.length > 0 ? availableGroups[0].id : allGroups[0]?.id || null);
    setEqArea('None');
    setEqUnitCount('1');
    setEqDefaultFreq(['d']);
    setEqModalVisible(true);
  };

  const openEditEquipment = (eq) => {
    setEditingEq(eq);
    setEqName(eq.name || '');
    setEqGroupId(eq.group_id);
    setEqArea(eq.area || 'None');
    setEqUnitCount(String(eq.unit_count || 1));
    setEqDefaultFreq(eq.default_freq || []);
    setEqModalVisible(true);
  };

  const toggleFreq = (code) => {
    if (eqDefaultFreq.includes(code)) {
      setEqDefaultFreq(eqDefaultFreq.filter((f) => f !== code));
    } else {
      setEqDefaultFreq([...eqDefaultFreq, code]);
    }
  };

  const handleSaveEquipment = () => {
    if (!eqName.trim() || !eqGroupId) {
      runAction({
        confirm: {
          title: 'Validation Error',
          message: 'Please provide both an equipment name and group.',
          confirmText: 'Understood',
          cancelText: 'Close',
          tone: 'default',
          icon: 'information-circle-outline',
        },
      });
      return;
    }

    const payload = {
      name: eqName.trim(),
      group_id: eqGroupId,
      area: eqArea === 'None' ? null : eqArea,
      unit_count: parseInt(eqUnitCount, 10) || 1,
      default_freq: eqDefaultFreq,
      // No toggle in the form: new equipment starts active, edits keep the current status
      is_active: editingEq ? editingEq.is_active ?? true : true,
    };

    const isEditing = !!editingEq;

    runAction({
      confirm: {
        title: isEditing ? 'Update Equipment?' : 'Add New Equipment?',
        message: `${isEditing ? 'Save changes to' : 'Add'} "${eqName.trim()}" in ${eqArea === 'None' ? 'general area' : eqArea}?`,
        confirmText: isEditing ? 'Save Equipment' : 'Add Equipment',
        cancelText: 'Cancel',
        tone: 'default',
        icon: 'hardware-chip-outline',
      },
      loading: isEditing ? 'Saving equipment...' : 'Adding equipment...',
      action: async () => {
        if (isEditing) {
          return await updateEquipment(editingEq.id, payload);
        }
        return await createEquipment(payload);
      },
      success: isEditing ? 'Equipment updated successfully' : 'Equipment added successfully',
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['equipment_all'] });
        queryClient.invalidateQueries({ queryKey: ['equipment'] });
        queryClient.invalidateQueries({ queryKey: ['approvals'] });
        queryClient.invalidateQueries({ queryKey: ['taskLogs'] });
        setEqModalVisible(false);
      },
    });
  };

  const handleToggleActive = (eq) => {
    const nextStatus = !eq.is_active;
    runAction({
      confirm: {
        title: nextStatus ? 'Activate Equipment?' : 'Deactivate Equipment?',
        message: `${nextStatus ? 'Activate' : 'Deactivate'} "${eq.name}"? ${nextStatus ? 'It will become selectable for maintenance scheduling.' : 'It will be hidden from new schedule setups.'}`,
        confirmText: nextStatus ? 'Activate' : 'Deactivate',
        cancelText: 'Cancel',
        tone: nextStatus ? 'default' : 'danger',
        icon: nextStatus ? 'checkmark-circle-outline' : 'pause-circle-outline',
      },
      loading: `${nextStatus ? 'Activating' : 'Deactivating'} equipment...`,
      action: async () => {
        await updateEquipment(eq.id, { is_active: nextStatus });
      },
      success: `Equipment ${nextStatus ? 'activated' : 'deactivated'} successfully`,
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['equipment_all'] });
        queryClient.invalidateQueries({ queryKey: ['equipment'] });
        queryClient.invalidateQueries({ queryKey: ['approvals'] });
        queryClient.invalidateQueries({ queryKey: ['taskLogs'] });
      },
    });
  };

  const handleSaveGroup = () => {
    if (!grpName.trim() || !grpCatId) {
      runAction({
        confirm: {
          title: 'Validation Error',
          message: 'Please provide a group name and select a category.',
          confirmText: 'Understood',
          cancelText: 'Close',
          tone: 'default',
          icon: 'information-circle-outline',
        },
      });
      return;
    }

    const catGroups = allGroups.filter((g) => g.category_id === grpCatId);
    runAction({
      confirm: {
        title: 'Add New Group?',
        message: `Create group "${grpName.trim()}" in this category?`,
        confirmText: 'Create Group',
        cancelText: 'Cancel',
        tone: 'default',
        icon: 'folder-outline',
      },
      loading: 'Creating group...',
      action: async () => {
        return await createGroup({
          category_id: grpCatId,
          item_no: grpItemNo ? parseInt(grpItemNo, 10) : catGroups.length + 1,
          name: grpName.trim(),
        });
      },
      success: 'Group created successfully',
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['groups_all'] });
        queryClient.invalidateQueries({ queryKey: ['groups'] });
        setGrpModalVisible(false);
        setGrpName('');
        setGrpItemNo('');
      },
    });
  };

  const handleRetry = () => {
    refetchCats();
    refetchGroups();
    refetchEq();
  };

  return (
    <View style={styles.screen}>
      <Header
        title="Task & Equipment"
        subtitle="Configure solar field equipment, groups and systems"
        navigation={navigation}
        rightAction={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity style={styles.topBtn} onPress={openAddEquipment}>
              <Ionicons name="add" size={18} color={colors.white} />
              <Text style={styles.topBtnText}>Add Equipment</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.topBtn, { backgroundColor: colors.darkSurface, borderColor: '#333', borderWidth: 1 }]}
              onPress={() => setGrpModalVisible(true)}
            >
              <Ionicons name="folder-outline" size={18} color={colors.white} />
              <Text style={styles.topBtnText}>Add Group</Text>
            </TouchableOpacity>
          </View>
        }
      />

      <PageContainer>
        {/* Error Banner with Retry */}
        {hasQueryError && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={20} color="#DC2626" />
            <Text style={styles.errorBannerText}>
              Unable to load equipment data. Please check your Supabase connection.
            </Text>
            <TouchableOpacity style={styles.retryBtn} onPress={handleRetry}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Duplicate Notice Banner (Dismissible) */}
        {showDedupeBanner && duplicatesReport.total > 0 && (
          <View style={styles.dedupeBanner}>
            <View style={styles.dedupeHeaderRow}>
              <View style={styles.dedupeLeft}>
                <Ionicons name="copy-outline" size={18} color="#D97706" />
                <Text style={styles.dedupeTitle}>
                  Possible duplicates found ({duplicatesReport.total}). Review before scheduling.
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity
                  onPress={() => setExpandDuplicates((v) => !v)}
                  style={styles.dedupeActionBtn}
                >
                  <Text style={styles.dedupeActionText}>
                    {expandDuplicates ? 'Hide details' : 'Review details'}
                  </Text>
                  <Ionicons
                    name={expandDuplicates ? 'chevron-up' : 'chevron-down'}
                    size={14}
                    color="#D97706"
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setShowDedupeBanner(false)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={16} color="#78716C" />
                </TouchableOpacity>
              </View>
            </View>

            {expandDuplicates && (
              <View style={styles.dedupeDetails}>
                <Text style={styles.dedupeHelpText}>
                  A SQL script with a safe ROLLBACK transaction is ready at docs/dedupe_review.sql to merge these records cleanly.
                </Text>
                {duplicatesReport.duplicateGroups.length > 0 && (
                  <View style={{ marginTop: 8 }}>
                    <Text style={styles.dedupeSubheading}>Duplicate Groups ({duplicatesReport.duplicateGroups.length}):</Text>
                    {duplicatesReport.duplicateGroups.map((g, idx) => (
                      <Text key={idx} style={styles.dedupeItemText}>
                        • "{g.name}" ({g.items.length} records)
                      </Text>
                    ))}
                  </View>
                )}
                {duplicatesReport.duplicateEquipment.length > 0 && (
                  <View style={{ marginTop: 8 }}>
                    <Text style={styles.dedupeSubheading}>Duplicate Equipment ({duplicatesReport.duplicateEquipment.length}):</Text>
                    {duplicatesReport.duplicateEquipment.map((e, idx) => (
                      <Text key={idx} style={styles.dedupeItemText}>
                        • "{e.name}" in {e.groupName || 'group'}{e.area ? ` (${e.area})` : ''} ({e.items.length} records)
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {/* Toolbar: search + one Filter button */}
        <View style={styles.toolbar}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={colors.textMuted} style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search equipment by name, group, or area..."
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery ? (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <FilterButton
            sections={filterSections}
            value={{ system: selectedSystem, area: areaFilter, status: statusFilter }}
            onChange={handleFilterChange}
            defaults={{ system: 'ALL', area: 'all', status: 'active' }}
            resultCount={filteredEq.length}
            resultLabel="equipment"
          />
        </View>

        {/* Equipment List grouped by group */}
        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 32 }} />
        ) : filteredEq.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="hardware-chip-outline" size={40} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              {equipmentList.length === 0
                ? 'No equipment found in the database. Run the seed SQL script in Supabase to initialize.'
                : searchQuery
                ? `No equipment matching "${searchQuery}" in ${selectedSystem === 'ALL' ? 'any system' : `System ${selectedSystem}`}.`
                : `No equipment found for ${selectedSystem === 'ALL' ? 'All Systems' : `System ${selectedSystem}`}.`}
            </Text>
            {(searchQuery || selectedSystem !== 'ALL') && equipmentList.length > 0 && (
              <TouchableOpacity
                style={styles.clearFilterBtn}
                onPress={() => {
                  setSearchQuery('');
                  setSelectedSystem('ALL');
                }}
              >
                <Text style={styles.clearFilterText}>Clear filters</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          groupedEquipment.map(({ group, items }) => (
            <View key={group.id} style={styles.groupSection}>
              {/* Group Header */}
              <View style={styles.groupSectionHeader}>
                <View style={styles.groupHeaderLeft}>
                  <View style={styles.groupItemBadge}>
                    <Text style={styles.groupItemBadgeText}>{group.item_no || '•'}</Text>
                  </View>
                  <Text style={styles.groupSectionTitle}>{group.name}</Text>
                  <Text style={styles.groupSectionCount}>({items.length})</Text>
                </View>
              </View>

              {/* Equipment Items in this group */}
              {items.map((eq) => (
                <View
                  key={eq.id}
                  style={[
                    styles.eqRowCard,
                    !eq.is_active && styles.eqRowCardInactive,
                  ]}
                >
                  <View style={styles.eqDetails}>
                    <View style={styles.eqTitleRow}>
                      <Text style={[styles.eqName, !eq.is_active && styles.textMuted]}>
                        {eq.name}
                      </Text>
                      {eq.area && (
                        <View style={styles.areaChip}>
                          <Text style={styles.areaChipText}>{eq.area}</Text>
                        </View>
                      )}
                      {!eq.is_active ? (
                        <View style={styles.inactiveTag}>
                          <Text style={styles.inactiveText}>Inactive</Text>
                        </View>
                      ) : null}
                    </View>

                    <Text style={styles.eqSubinfo}>
                      {eq.group?.category ? `System ${eq.group.category.code} • ` : ''}
                      {group.name}
                      {eq.unit_count > 1 ? ` • ${eq.unit_count} units` : ''}
                    </Text>

                    {eq.default_freq && eq.default_freq.length > 0 && (
                      <View style={styles.freqRow}>
                        <Text style={styles.freqLabel}>Default:</Text>
                        {eq.default_freq.map((f) => (
                          <FrequencyBadge key={f} freq={f} size="small" />
                        ))}
                      </View>
                    )}
                  </View>

                  <View style={styles.eqActions}>
                      <>
                        <View style={styles.switchWrap}>
                          <Text style={styles.switchLabel}>{eq.is_active ? 'Active' : 'Off'}</Text>
                          <Switch
                            value={eq.is_active}
                            onValueChange={() => handleToggleActive(eq)}
                            trackColor={{ false: colors.border, true: colors.primary }}
                            thumbColor={colors.white}
                          />
                        </View>
                        <TouchableOpacity
                          style={styles.editBtn}
                          onPress={() => openEditEquipment(eq)}
                          accessibilityLabel="Edit equipment"
                        >
                          <Ionicons name="create-outline" size={18} color={colors.primaryDark} />
                        </TouchableOpacity>
                      </>
                  </View>
                </View>
              ))}
            </View>
          ))
        )}

        {!loading && filteredEq.length > 0 ? (
          <Pagination
            currentPage={Math.min(page, Math.max(Math.ceil(filteredEq.length / pageSize), 1))}
            pageSize={pageSize}
            totalItems={filteredEq.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            style={{ marginTop: 4 }}
          />
        ) : null}

        {/* Equipment Modal (Add / Edit) */}
        <FloatingModal visible={eqModalVisible}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {editingEq ? 'Edit Equipment' : 'Add New Equipment'}
                </Text>
                <TouchableOpacity onPress={() => setEqModalVisible(false)}>
                  <Ionicons name="close" size={24} color={colors.dark} />
                </TouchableOpacity>
              </View>

              <ScrollView>
                <Text style={styles.fieldLabel}>Equipment Name *</Text>
                <TextInput
                  style={styles.modalInput}
                  value={eqName}
                  onChangeText={setEqName}
                  placeholder="E.g., Inverter 13, Transformer 7..."
                />

                <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Group *</Text>
                <GroupPicker
                  groups={allGroups}
                  categories={categories}
                  value={eqGroupId}
                  onChange={setEqGroupId}
                />

                <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Area (Optional)</Text>
                <View style={styles.areaOptionsRow}>
                  {['None', 'Area 1', 'Area 2', 'Area 3'].map((a) => (
                    <TouchableOpacity
                      key={a}
                      style={[
                        styles.areaOptBtn,
                        eqArea === a && styles.areaOptBtnSelected,
                      ]}
                      onPress={() => setEqArea(a)}
                    >
                      <Text
                        style={[
                          styles.areaOptText,
                          eqArea === a && styles.areaOptTextSelected,
                        ]}
                      >
                        {a}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Units Count</Text>
                <TextInput
                  style={styles.modalInput}
                  value={eqUnitCount}
                  onChangeText={setEqUnitCount}
                  placeholder="1"
                  keyboardType="numeric"
                />

                <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Default Frequencies</Text>
                <View style={styles.freqToggleRow}>
                  {['d', 'w', 'M', 'Q', 'SA'].map((f) => {
                    const isSelected = eqDefaultFreq.includes(f);
                    return (
                      <TouchableOpacity
                        key={f}
                        style={[
                          styles.freqToggleBtn,
                          isSelected && styles.freqToggleBtnSelected,
                        ]}
                        onPress={() => toggleFreq(f)}
                      >
                        <Text style={[styles.freqToggleText, isSelected && styles.freqToggleTextSelected]}>
                          {f}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.modalBtnRow}>
                  <TouchableOpacity
                    style={styles.modalCancelBtn}
                    onPress={() => setEqModalVisible(false)}
                  >
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.modalSaveBtn}
                    onPress={handleSaveEquipment}
                    disabled={eqSaving}
                  >
                    {eqSaving ? (
                      <ActivityIndicator color={colors.white} size="small" />
                    ) : (
                      <Text style={styles.modalSaveText}>Save</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </View>
        </FloatingModal>

        {/* Group Modal */}
        <FloatingModal visible={grpModalVisible}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Add New Equipment Group</Text>
                <TouchableOpacity onPress={() => setGrpModalVisible(false)}>
                  <Ionicons name="close" size={24} color={colors.dark} />
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>Category *</Text>
              <View style={styles.groupPills}>
                {categories.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    style={[
                      styles.groupPill,
                      grpCatId === c.id && styles.groupPillSelected,
                    ]}
                    onPress={() => setGrpCatId(c.id)}
                  >
                    <Text
                      style={[
                        styles.groupPillText,
                        grpCatId === c.id && styles.groupPillTextSelected,
                      ]}
                    >
                      {c.code}. {c.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Item Number (e.g. 6)</Text>
              <TextInput
                style={styles.modalInput}
                value={grpItemNo}
                onChangeText={setGrpItemNo}
                placeholder="Item No"
                keyboardType="numeric"
              />

              <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Group Name *</Text>
              <TextInput
                style={styles.modalInput}
                value={grpName}
                onChangeText={setGrpName}
                placeholder="E.g., Solar Tracker Motors..."
              />

              <View style={styles.modalBtnRow}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setGrpModalVisible(false)}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.modalSaveBtn}
                  onPress={handleSaveGroup}
                  disabled={grpSaving}
                >
                  {grpSaving ? (
                    <ActivityIndicator color={colors.white} size="small" />
                  ) : (
                    <Text style={styles.modalSaveText}>Create Group</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </FloatingModal>
      </PageContainer>
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
    zIndex: 100,
  },
  restoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
  },
  restoreBtnText: { fontSize: 13, fontWeight: '700', color: colors.primaryDark },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  topBtnText: {
    color: colors.white,
    fontWeight: '700',
    fontSize: 12,
    marginLeft: 4,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    color: '#991B1B',
    fontWeight: '600',
  },
  retryBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  retryBtnText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  dedupeBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  dedupeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dedupeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 8,
  },
  dedupeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400E',
    flex: 1,
  },
  dedupeActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: '#FEF3C7',
  },
  dedupeActionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
  },
  dedupeDetails: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#FDE68A',
  },
  dedupeHelpText: {
    fontSize: 12,
    color: '#78350F',
    marginBottom: 6,
  },
  dedupeSubheading: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
    marginBottom: 2,
  },
  dedupeItemText: {
    fontSize: 11,
    color: '#78350F',
    marginLeft: 6,
    marginBottom: 2,
  },
  categoryBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  catPill: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  catPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  catPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.dark,
  },
  catPillTextActive: {
    color: colors.white,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    minHeight: layout.minTouchTarget,
    flex: 1,
    minWidth: 0,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.dark,
  },
  emptyContainer: {
    padding: 32,
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyText: {
    marginTop: 8,
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 420,
  },
  clearFilterBtn: {
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.primaryVeryLight,
    borderRadius: 8,
  },
  clearFilterText: {
    color: colors.primaryDark,
    fontSize: 13,
    fontWeight: '700',
  },
  groupSection: {
    marginBottom: 18,
  },
  groupSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginBottom: 6,
  },
  groupHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  groupItemBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupItemBadgeText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '800',
  },
  groupSectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.dark,
  },
  groupSectionCount: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '600',
  },
  eqRowCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  eqRowCardInactive: {
    backgroundColor: '#F5F7FA',
    opacity: 0.7,
  },
  eqDetails: {
    flex: 1,
    marginRight: 12,
  },
  eqTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  eqName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.dark,
  },
  areaChip: {
    backgroundColor: '#F5F9FD',
    borderWidth: 1,
    borderColor: '#C9DCF0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  areaChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1C5089',
  },
  textMuted: {
    color: colors.textMuted,
  },
  inactiveTag: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  inactiveText: {
    fontSize: 10,
    color: colors.textMuted,
    fontWeight: '700',
  },
  eqSubinfo: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 3,
  },
  freqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  freqLabel: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
    marginRight: 2,
  },
  eqActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  switchWrap: {
    alignItems: 'center',
  },
  switchLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 2,
  },
  editBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.primaryVeryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: colors.white,
    width: '100%',
    maxWidth: 480,
    borderRadius: 16,
    padding: 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.dark,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.dark,
    marginBottom: 6,
  },
  modalInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 14,
    color: colors.dark,
  },
  groupPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  groupPill: {
    backgroundColor: colors.background,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  groupPillSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  groupPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.dark,
  },
  groupPillTextSelected: {
    color: colors.white,
  },
  areaOptionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  areaOptBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
  },
  areaOptBtnSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  areaOptText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.dark,
  },
  areaOptTextSelected: {
    color: colors.white,
  },
  freqToggleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  freqToggleBtn: {
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  freqToggleBtnSelected: {
    backgroundColor: colors.primaryVeryLight,
    borderColor: colors.primary,
  },
  freqToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  freqToggleTextSelected: {
    color: colors.primaryDark,
  },
  modalSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 20,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.background,
  },
  modalCancelText: {
    color: colors.textSecondary,
    fontWeight: '600',
  },
  modalSaveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.primary,
  },
  modalSaveText: {
    color: colors.white,
    fontWeight: '700',
  },
});
