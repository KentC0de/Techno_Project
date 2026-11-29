import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchScheduleRules, fetchTaskLogs } from '../../lib/dataService';
import {
  formatDate,
  parseDate,
  addDays,
  getWorkWeek,
  expandRuleDueDates,
} from '../../utils/schedule';
import { supabase, isConfigured } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useSubmittedReportsCount } from '../../hooks/useSubmittedReportsCount';
import Header from '../../components/Header';
import PageContainer from '../../components/PageContainer';
import Pagination from '../../components/Pagination';
import FilterButton from '../../components/FilterButton';
import ReportDetailSlideOver from '../../components/ReportDetailSlideOver';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import { useWorkers } from '../../hooks/useWorkers';
import { a11yRole } from '../../utils/a11y';
import { colors } from '../../theme';

const REPORTS_PAGE_SIZE = 10;

const DEFAULT_FILTERS = { status: 'all', group: 'all', system: 'ALL', range: 'day' };

function getStatusPill(status) {
  switch (status) {
    case 'submitted':
      return { label: 'Submitted - Needs Approval', bg: '#FEF3C7', text: '#B45309', dot: '#F59E0B' };
    case 'reviewed':
      return { label: 'Approved', bg: '#EAF2FA', text: '#1C5089', dot: '#2563A6' };
    case 'returned':
      return { label: 'Returned for Correction', bg: '#FEF2F2', text: '#DC2626', dot: '#DC2626' };
    case 'draft':
      return { label: 'Draft', bg: '#F1F5F9', text: '#475569', dot: '#64748B' };
    default:
      return null;
  }
}

export default function DailyReportsScreen({ navigation, route }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const queryClient = useQueryClient();

  const [filters, setFiltersState] = useState(DEFAULT_FILTERS);
  const setFilters = useCallback((updater) => {
    setFiltersState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      return { ...prev, ...next };
    });
  }, []);
  const [selectedDayStr, setSelectedDayStr] = useState(formatDate(new Date()));
  const [searchQuery, setSearchQuery] = useState('');
  const [reportsPage, setReportsPage] = useState(1);
  const [slideOverReport, setSlideOverReport] = useState({
    visible: false,
    groupId: null,
    date: null,
    reportId: null,
  });

  const { count: submittedReportsCount } = useSubmittedReportsCount({ enabled: isAdmin });
  const { groups: workerGroupsList = [] } = useWorkerGroups();
  const { data: workerData } = useWorkers();

  const profilesMap = useMemo(() => {
    const map = new Map();
    if (workerData?.allUsers) {
      workerData.allUsers.forEach((u) => map.set(u.id, u.full_name));
    }
    return map;
  }, [workerData]);

  // Route params: reportGroupId / reportDate / reportId open the slide-over (deep links, bell, reload)
  useEffect(() => {
    const p = route?.params;
    if (p?.reportGroupId || p?.reportDate) {
      const date = p.reportDate || selectedDayStr;
      setSlideOverReport({
        visible: true,
        groupId: p.reportGroupId || null,
        date,
        reportId: p.reportId || null,
      });
      if (p.reportDate) setSelectedDayStr(p.reportDate);
    }
    if (p?.status) {
      setFilters({ status: p.status, range: p.status === 'submitted' ? 'week' : 'day' });
    }
  }, [route?.params?.reportGroupId, route?.params?.reportDate, route?.params?.reportId, route?.params?.status]);

  const invalidateAll = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['approvals'] });
    queryClient.invalidateQueries({ queryKey: ['pending_approvals'] });
    queryClient.invalidateQueries({ queryKey: ['taskLogs'] });
    queryClient.invalidateQueries({ queryKey: ['task_logs'] });
    queryClient.invalidateQueries({ queryKey: ['schedule_rules'] });
    queryClient.invalidateQueries({ queryKey: ['daily_reports'] });
    queryClient.invalidateQueries({ queryKey: ['submitted_reports_count'] });
    queryClient.invalidateQueries({ queryKey: ['activity_logs'] });
  }, [queryClient]);

  const reportsRange = useMemo(() => {
    const today = new Date();
    if (filters.range === 'week') {
      const w = getWorkWeek(selectedDayStr);
      return { start: w.start, end: w.end };
    }
    if (filters.range === 'last7') {
      return { start: formatDate(addDays(today, -6)), end: formatDate(today) };
    }
    return { start: selectedDayStr, end: selectedDayStr };
  }, [filters.range, selectedDayStr]);

  const {
    data: rules = [],
    isLoading: rulesLoading,
    error: rulesError,
    refetch: refetchRules,
  } = useQuery({
    queryKey: ['schedule_rules'],
    queryFn: () => fetchScheduleRules(),
    staleTime: 30 * 1000,
  });

  const {
    data: dailyReports = [],
    isLoading: dailyReportsLoading,
    error: reportsError,
  } = useQuery({
    queryKey: ['daily_reports', 'list_view', reportsRange.start, reportsRange.end],
    queryFn: async () => {
      if (!isConfigured || !supabase) return [];
      const { data, error } = await supabase
        .from('daily_reports')
        .select('*')
        .gte('report_date', reportsRange.start)
        .lte('report_date', reportsRange.end);
      if (error) {
        if (error.code === '42P01' || error.code === '42703') return [];
        throw error;
      }
      return data || [];
    },
    staleTime: 15 * 1000,
  });

  const { data: rangeLogs = [] } = useQuery({
    queryKey: ['task_logs', 'reports_range', reportsRange.start, reportsRange.end],
    queryFn: () => fetchTaskLogs(reportsRange.start, reportsRange.end),
    staleTime: 15 * 1000,
  });

  const reportRows = useMemo(() => {
    const reportMap = new Map(dailyReports.map((r) => [`${r.worker_group_id}_${r.report_date}`, r]));
    const logMap = new Map(rangeLogs.map((l) => [`${l.rule_id}_${l.due_date}`, l]));

    const dStart = parseDate(reportsRange.start);
    const dEnd = parseDate(reportsRange.end);
    const dateList = [];
    let cur = new Date(dStart);
    while (cur <= dEnd) {
      dateList.push(formatDate(cur));
      cur = addDays(cur, 1);
    }

    const q = searchQuery.trim().toLowerCase();
    const result = [];

    for (const date of dateList) {
      for (const wg of workerGroupsList) {
        if (filters.group && filters.group !== 'all' && filters.group !== wg.id) continue;

        const groupRules = rules.filter((r) => {
          if (r.worker_group_id !== wg.id) return false;
          if (filters.system && filters.system !== 'ALL') {
            const code = r.equipment?.group?.category?.code || r.category?.code;
            if (code && code !== filters.system) return false;
          }
          return expandRuleDueDates(r, date, date).length > 0;
        });
        if (groupRules.length === 0) continue;

        if (q) {
          const matches =
            wg.name.toLowerCase().includes(q) ||
            groupRules.some((r) => {
              const eq = (r.equipment?.name || '').toLowerCase();
              const gn = (r.equipment?.group?.name || '').toLowerCase();
              return eq.includes(q) || gn.includes(q);
            });
          if (!matches) continue;
        }

        const rep = reportMap.get(`${wg.id}_${date}`) || null;
        // Only APPROVED tasks (status 'done') count as completed.
        let completedCount = 0;
        let waitingCount = 0;
        let remainingCount = 0;
        for (const r of groupRules) {
          const l = logMap.get(`${r.id}_${date}`);
          if (l && l.status === 'done') completedCount++;
          else if (l && (l.status === 'draft' || l.status === 'submitted' || l.status === 'rejected')) waitingCount++;
          else remainingCount++;
        }

        const repStatus = rep?.status || null;
        if (filters.status && filters.status !== 'all') {
          if (filters.status === 'none' ? repStatus !== null : repStatus !== filters.status) continue;
        }

        result.push({
          key: `${wg.id}_${date}`,
          groupId: wg.id,
          groupName: wg.name,
          groupColor: wg.color || colors.primary,
          date,
          submittedBy: rep?.submitted_by ? profilesMap.get(rep.submitted_by) || 'Worker' : '-',
          completedCount,
          remainingCount,
          waitingCount,
          status: repStatus,
          reportId: rep?.id || null,
        });
      }
    }

    result.sort((a, b) => {
      if (a.status === 'submitted' && b.status !== 'submitted') return -1;
      if (a.status !== 'submitted' && b.status === 'submitted') return 1;
      return b.date.localeCompare(a.date);
    });
    return result;
  }, [dailyReports, rangeLogs, reportsRange, rules, workerGroupsList, filters.group, filters.system, filters.status, searchQuery, profilesMap]);

  const visibleNeedsReview = useMemo(
    () => reportRows.filter((r) => r.status === 'submitted').length,
    [reportRows]
  );
  const hiddenNeedsReview = Math.max(0, (submittedReportsCount || 0) - visibleNeedsReview);

  useEffect(() => {
    setReportsPage(1);
  }, [filters, selectedDayStr, searchQuery]);

  const paginatedRows = useMemo(() => {
    const start = (reportsPage - 1) * REPORTS_PAGE_SIZE;
    return reportRows.slice(start, start + REPORTS_PAGE_SIZE);
  }, [reportRows, reportsPage]);

  const filterSections = useMemo(
    () => [
      {
        key: 'status',
        label: 'Status',
        type: 'single',
        options: [
          { value: 'all', label: 'All' },
          { value: 'submitted', label: 'Needs approval' },
          { value: 'reviewed', label: 'Approved' },
          { value: 'returned', label: 'Returned' },
          { value: 'draft', label: 'Draft' },
          { value: 'none', label: 'Not reported' },
        ],
      },
      {
        key: 'group',
        label: 'Worker group',
        type: 'single',
        options: [
          { value: 'all', label: 'All' },
          ...workerGroupsList.map((g) => ({ value: g.id, label: g.name, dot: g.color || colors.primary })),
        ],
      },
      {
        key: 'system',
        label: 'System',
        type: 'single',
        options: [
          { value: 'ALL', label: 'All Systems' },
          { value: 'A', label: 'A - Inverter Station Area' },
          { value: 'B', label: 'B - PV Field Area' },
          { value: 'C', label: 'C - MV & LV System' },
          { value: 'D', label: 'D - Other System' },
        ],
      },
      {
        key: 'range',
        label: 'Date range',
        type: 'single',
        options: [
          { value: 'day', label: 'Selected day' },
          { value: 'week', label: 'This work week' },
          { value: 'last7', label: 'Last 7 days' },
        ],
      },
    ],
    [workerGroupsList]
  );

  const handleOpen = (groupId, date, reportId = null) => {
    setSlideOverReport({ visible: true, groupId, date, reportId });
    if (navigation?.setParams) {
      navigation.setParams({ reportGroupId: groupId, reportDate: date, reportId });
    }
  };

  const handleClose = () => {
    setSlideOverReport({ visible: false, groupId: null, date: null, reportId: null });
    if (navigation?.setParams) {
      navigation.setParams({ reportGroupId: undefined, reportDate: undefined, reportId: undefined, status: undefined });
    }
    invalidateAll();
  };

  const shiftDay = (delta) => {
    setSelectedDayStr((prev) => formatDate(addDays(parseDate(prev), delta)));
  };

  const handleClearFilters = () => {
    setFiltersState(DEFAULT_FILTERS);
    setSearchQuery('');
  };

  const handleShowAllNeedsReview = () => {
    setFilters({ status: 'submitted', range: 'week' });
  };

  const isToday = selectedDayStr === formatDate(new Date());
  const loading = rulesLoading || dailyReportsLoading;
  const error = rulesError?.message || reportsError?.message || '';

  return (
    <View style={styles.screen}>
      <Header
        title="Daily Reports"
        subtitle={
          submittedReportsCount > 0
            ? `${submittedReportsCount} waiting for approval`
            : 'Review what each worker group submitted'
        }
        navigation={navigation}
      />

      <PageContainer>
        {error ? (
          <View style={styles.errorBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 8 }}>
              <Ionicons name="alert-circle" size={20} color="#DC2626" />
              <Text style={styles.errorBannerText}>{error}</Text>
            </View>
            <TouchableOpacity style={styles.retryBtn} onPress={() => refetchRules()}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.controlsBar}>
          <View style={styles.navButtonGroup}>
            <TouchableOpacity
              style={styles.iconNavBtn}
              onPress={() => shiftDay(-1)}
              {...a11yRole('button')}
              accessibilityLabel="Previous day"
            >
              <Ionicons name="chevron-back" size={20} color={colors.dark} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.todayBtn}
              onPress={() => setSelectedDayStr(formatDate(new Date()))}
              {...a11yRole('button')}
            >
              <Text style={styles.todayBtnText}>Today</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconNavBtn}
              onPress={() => shiftDay(1)}
              {...a11yRole('button')}
              accessibilityLabel="Next day"
            >
              <Ionicons name="chevron-forward" size={20} color={colors.dark} />
            </TouchableOpacity>
            <Text style={styles.currentRangeTitle}>
              {isToday ? `Today, ${selectedDayStr}` : selectedDayStr}
            </Text>
          </View>
        </View>

        <View style={styles.unifiedToolbar}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={16} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search group or equipment..."
              placeholderTextColor={colors.textMuted}
            />
            {searchQuery ? (
              <TouchableOpacity onPress={() => setSearchQuery('')} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <FilterButton
            sections={filterSections}
            value={filters}
            onChange={setFilters}
            resultCount={reportRows.length}
          />
        </View>

        <View style={styles.reportsCard}>
          {hiddenNeedsReview > 0 && (
            <View style={styles.reportsInfoBanner}>
              <View style={styles.reportsInfoBannerLeft}>
                <Ionicons name="alert-circle-outline" size={16} color="#B45309" />
                <Text style={styles.reportsInfoBannerText}>
                  {hiddenNeedsReview} {hiddenNeedsReview === 1 ? 'report needs' : 'reports need'} approval on other days
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleShowAllNeedsReview}
                style={styles.reportsInfoBannerBtn}
                activeOpacity={0.8}
                {...a11yRole('button')}
              >
                <Text style={styles.reportsInfoBannerBtnText}>Show</Text>
              </TouchableOpacity>
            </View>
          )}

          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 32 }} />
          ) : paginatedRows.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="document-text-outline" size={32} color={colors.textMuted} />
              <Text style={styles.emptyCardText}>No reports for this selection</Text>
              <TouchableOpacity
                onPress={handleClearFilters}
                style={styles.clearFiltersBtn}
                activeOpacity={0.8}
                {...a11yRole('button')}
              >
                <Text style={styles.clearFiltersBtnText}>Clear filters</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator
                style={styles.tableScrollWrapper}
                contentContainerStyle={styles.tableScrollContent}
              >
                <View style={styles.table}>
                  <View style={styles.tableHeader}>
                    <Text style={[styles.th, styles.colGroup]} numberOfLines={1}>WORKER GROUP</Text>
                    <Text style={[styles.th, styles.colPerson]} numberOfLines={1}>SUBMITTED BY</Text>
                    <Text style={[styles.th, styles.colDate]} numberOfLines={1}>REPORTING DATE</Text>
                    <Text style={[styles.th, styles.colNum]} numberOfLines={1}>TASKS COMPLETED</Text>
                    <Text style={[styles.th, styles.colNum]} numberOfLines={1}>TASKS REMAINING</Text>
                    <Text style={[styles.th, styles.colStatus]} numberOfLines={1}>REPORT STATUS</Text>
                    <Text style={[styles.th, styles.colAction]} numberOfLines={1}>ACTION</Text>
                  </View>

                  {paginatedRows.map((row) => {
                    const pill = getStatusPill(row.status);
                    const needsReview = row.status === 'submitted';
                    return (
                      <View key={row.key} style={styles.tableRow}>
                        <View style={[styles.td, styles.colGroup, styles.groupCell]}>
                          <View style={[styles.dot, { backgroundColor: row.groupColor }]} />
                          <Text style={styles.groupName} numberOfLines={1}>{row.groupName}</Text>
                        </View>
                        <Text style={[styles.td, styles.colPerson]} numberOfLines={1}>{row.submittedBy}</Text>
                        <Text style={[styles.td, styles.colDate]} numberOfLines={1}>{row.date}</Text>
                        <View style={[styles.td, styles.colNum]}>
                          <Text style={styles.boldNum}>{row.completedCount}</Text>
                          {row.waitingCount > 0 ? (
                            <Text style={styles.waitingNum}>+{row.waitingCount} to approve</Text>
                          ) : null}
                        </View>
                        <Text style={[styles.td, styles.colNum]}>{row.remainingCount}</Text>
                        <View style={[styles.td, styles.colStatus]}>
                          {pill ? (
                            <View style={[styles.statusPill, { backgroundColor: pill.bg }]}>
                              <View style={[styles.pillDot, { backgroundColor: pill.dot }]} />
                              <Text style={[styles.statusPillText, { color: pill.text }]} numberOfLines={1}>
                                {pill.label}
                              </Text>
                            </View>
                          ) : (
                            <Text style={styles.dashText}>-</Text>
                          )}
                        </View>
                        <View style={[styles.td, styles.colAction]}>
                          <TouchableOpacity
                            style={needsReview ? styles.viewBtnOutlined : styles.plainLinkWrapper}
                            onPress={() => handleOpen(row.groupId, row.date, row.reportId)}
                            activeOpacity={0.8}
                            {...a11yRole('button')}
                            accessibilityLabel={`View report ${row.groupName} ${row.date}`}
                          >
                            <Text style={needsReview ? styles.viewBtnOutlinedText : styles.plainLinkText}>
                              View Report
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>

              {reportRows.length > REPORTS_PAGE_SIZE && (
                <View style={{ marginTop: 16 }}>
                  <Pagination
                    currentPage={reportsPage}
                    totalItems={reportRows.length}
                    pageSize={REPORTS_PAGE_SIZE}
                    onPageChange={setReportsPage}
                  />
                </View>
              )}
            </>
          )}
        </View>

        <ReportDetailSlideOver
          visible={slideOverReport.visible}
          onClose={handleClose}
          groupId={slideOverReport.groupId}
          date={slideOverReport.date}
          reportId={slideOverReport.reportId}
        />
      </PageContainer>
    </View>
  );
}

const styles = StyleSheet.create({
  boldNum: {
    fontWeight: '700',
  },
  clearFiltersBtn: {
    marginTop: 6,
    backgroundColor: colors.primary,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 6,
  },
  clearFiltersBtnText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
  colAction: {
    width: 130,
    flexShrink: 0,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  colDate: {
    flex: 1.0,
    paddingRight: 8,
  },
  colGroup: {
    flex: 1.4,
    paddingRight: 8,
  },
  colNum: {
    flex: 0.9,
    textAlign: 'center',
    justifyContent: 'center',
  },
  colPerson: {
    flex: 1.2,
    paddingRight: 8,
  },
  colStatus: {
    flex: 1.6,
    paddingRight: 8,
  },
  controlsBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.white,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
    flexWrap: 'wrap',
    gap: 10,
  },
  currentRangeTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.dark,
    marginLeft: 6,
  },
  dashText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  emptyCard: {
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyCardText: {
    fontSize: 14,
    color: colors.textMuted,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
  },
  errorBannerText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  groupCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  groupName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.dark,
  },
  iconNavBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navButtonGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  pillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  plainLinkText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  plainLinkWrapper: {
    paddingVertical: 5,
    paddingHorizontal: 4,
    flexShrink: 0,
  },
  reportsCard: {
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    width: '100%',
  },
  reportsInfoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 14,
    gap: 8,
  },
  reportsInfoBannerBtn: {
    backgroundColor: '#F59E0B',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  reportsInfoBannerBtnText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '700',
  },
  reportsInfoBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  reportsInfoBannerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
  },
  retryBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    marginLeft: 8,
  },
  retryBtnText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  searchBox: {
    flex: 1,
    minWidth: 220,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.dark,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  table: {
    width: '100%',
    minWidth: 760,
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 10,
    marginBottom: 6,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  tableScrollContent: {
    width: '100%',
  },
  tableScrollWrapper: {
    width: '100%',
  },
  td: {
    fontSize: 13,
    color: colors.dark,
  },
  th: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  todayBtn: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  todayBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.dark,
  },
  unifiedToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
    flexWrap: 'wrap',
  },
  viewBtnOutlined: {
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 12,
    flexShrink: 0,
  },
  viewBtnOutlinedText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  waitingNum: {
    fontSize: 12,
    color: '#B45309',
    marginTop: 2,
  },
});

