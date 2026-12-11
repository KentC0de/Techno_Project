import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, RefreshControl, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import WorkerHeader from '../../components/WorkerHeader';
import Pagination from '../../components/Pagination';
import ErrorMessage from '../../components/ErrorMessage';
import { useAuth } from '../../context/AuthContext';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import { fetchGroupDailyReports } from '../../lib/dataService';
import { a11yRole } from '../../utils/a11y';
import { colors } from '../../theme';

const PAGE_SIZE = 8;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const STATUS_META = {
  submitted: { label: 'Submitted', bg: '#E6EEFD', fg: '#1C5089' },
  reviewed: { label: 'Approved', bg: '#DCFCE7', fg: '#166534' },
  returned: { label: 'Returned', bg: '#FEE2E2', fg: '#B91C1C' },
};

const SEGMENTS = [
  { key: 'all', label: 'All' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'reviewed', label: 'Approved' },
  { key: 'returned', label: 'Returned' },
];

function submittedLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${MONTHS[d.getMonth()].charAt(0)}${MONTHS[d.getMonth()].slice(1).toLowerCase()} ${d.getDate()}, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

// Reports menu: the daily reports this group already submitted.
export default function WorkerReportsScreen({ navigation }) {
  const { user } = useAuth();
  const { groups, groupByUser } = useWorkerGroups();
  const myGroupId = user?.id ? groupByUser?.[user.id] : null;
  const myGroup = myGroupId ? (groups || []).find((g) => g.id === myGroupId) : null;

  const [segment, setSegment] = useState('all');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const {
    data: reports = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['daily_reports', 'history', myGroupId],
    queryFn: () => fetchGroupDailyReports(myGroupId, 60),
    enabled: !!myGroupId,
    staleTime: 15 * 1000,
  });

  // only reports that were actually submitted (drafts are still being prepared in My Tasks)
  const submitted = useMemo(() => reports.filter((r) => r.status && r.status !== 'draft'), [reports]);
  const filtered = useMemo(
    () => (segment === 'all' ? submitted : submitted.filter((r) => r.status === segment)),
    [submitted, segment]
  );

  useEffect(() => {
    setPage(1);
  }, [segment]);

  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  return (
    <View style={styles.screen}>
      <WorkerHeader title="Reports" />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
      >
        <Text style={styles.intro}>
          Daily reports submitted{myGroup ? ` by ${myGroup.name}` : ''}.
        </Text>

        <View style={styles.segments}>
          {SEGMENTS.map((s) => {
            const on = segment === s.key;
            return (
              <TouchableOpacity
                key={s.key}
                style={[styles.segBtn, on && styles.segBtnOn]}
                onPress={() => setSegment(s.key)}
                activeOpacity={0.8}
                {...a11yRole('button')}
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.segText, on && styles.segTextOn]}>{s.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {!myGroupId ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>You are not in a worker group yet, so there are no reports to show.</Text>
          </View>
        ) : isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />
        ) : error ? (
          <ErrorMessage message={error.message} onRetry={refetch} />
        ) : filtered.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="document-text-outline" size={28} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              {segment === 'all' ? 'No reports submitted yet.' : 'No reports with this status.'}
            </Text>
          </View>
        ) : (
          <>
            {visible.map((r) => {
              const meta = STATUS_META[r.status] || STATUS_META.submitted;
              const [y, m, d] = String(r.report_date || '').split('-').map(Number);
              const sub = submittedLabel(r.submitted_at);
              return (
                <TouchableOpacity
                  key={r.id}
                  style={[styles.card, r.status === 'returned' && styles.cardReturned]}
                  onPress={() => navigation.navigate('WorkerReviewReport', { reportDate: r.report_date })}
                  activeOpacity={0.85}
                  {...a11yRole('button')}
                >
                  <View style={styles.dateBox}>
                    <Text style={styles.dateDay}>{d || '-'}</Text>
                    <Text style={styles.dateMonth}>{m ? MONTHS[m - 1] : ''}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.cardTop}>
                      <Text style={styles.cardTitle} numberOfLines={1}>Daily Maintenance Report</Text>
                      <View style={[styles.chip, { backgroundColor: meta.bg }]}>
                        <Text style={[styles.chipText, { color: meta.fg }]}>{meta.label}</Text>
                      </View>
                    </View>
                    <Text style={styles.cardSub}>
                      {r.tasks_assigned || 0} task{(r.tasks_assigned || 0) === 1 ? '' : 's'} {'\u2022'} {r.tasks_completed || 0} completed
                      {r.issues_count ? ` \u2022 ${r.issues_count} issue${r.issues_count === 1 ? '' : 's'}` : ''}
                    </Text>
                    {sub ? <Text style={styles.cardNote}>Submitted {sub}</Text> : null}
                    {r.status === 'returned' && r.review_remarks ? (
                      <Text style={styles.returnNote} numberOfLines={2}>Comment: {r.review_remarks}</Text>
                    ) : null}
                    {r.status === 'submitted' ? <Text style={styles.cardNote}>Waiting for review</Text> : null}
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              );
            })}
            {filtered.length > PAGE_SIZE ? (
              <Pagination currentPage={page} pageSize={PAGE_SIZE} totalItems={filtered.length} onPageChange={setPage} />
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  intro: { fontSize: 13, color: colors.textSecondary },
  segments: { flexDirection: 'row', backgroundColor: '#E9EDF7', borderRadius: 14, padding: 4 },
  segBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 9, borderRadius: 11 },
  segBtnOn: { backgroundColor: colors.white },
  segText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  segTextOn: { color: colors.dark },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardReturned: { backgroundColor: '#FFF5F5', borderColor: '#FECACA' },
  dateBox: {
    width: 50,
    height: 56,
    borderRadius: 14,
    backgroundColor: '#E6EEFD',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateDay: { fontSize: 20, fontWeight: '800', color: colors.dark },
  dateMonth: { fontSize: 10, fontWeight: '800', color: colors.primaryDark, letterSpacing: 0.6 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '800', color: colors.dark },
  chip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  chipText: { fontSize: 11, fontWeight: '800' },
  cardSub: { fontSize: 13, color: colors.textSecondary, marginTop: 4 },
  cardNote: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  returnNote: { fontSize: 12, color: '#B91C1C', marginTop: 4 },
  emptyBox: { alignItems: 'center', gap: 8, padding: 28, backgroundColor: colors.white, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  emptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
});
