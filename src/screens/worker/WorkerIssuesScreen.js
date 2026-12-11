import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, RefreshControl, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import WorkerHeader from '../../components/WorkerHeader';
import IssueStatusChip from '../../components/IssueStatusChip';
import Pagination from '../../components/Pagination';
import ErrorMessage from '../../components/ErrorMessage';
import { useAuth } from '../../context/AuthContext';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import { fetchIssues } from '../../lib/dataService';
import { formatDisplayDate } from '../../utils/dateFormat';
import { a11yRole } from '../../utils/a11y';
import { colors } from '../../theme';

const PAGE_SIZE = 8;
const SEGMENTS = [
  { key: 'all', label: 'All Issues' },
  { key: 'unresolved', label: 'Unresolved' },
  { key: 'resolved', label: 'Resolved' },
];

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// Issues menu: every issue reported by the worker's group, with its review status.
export default function WorkerIssuesScreen({ navigation }) {
  const { user } = useAuth();
  const { groupByUser } = useWorkerGroups();
  const myGroupId = user?.id ? groupByUser?.[user.id] : null;

  const [segment, setSegment] = useState('all');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const {
    data: issues = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['issues', 'worker_group', myGroupId],
    queryFn: () => fetchIssues({ groupId: myGroupId }),
    enabled: !!myGroupId,
    staleTime: 15 * 1000,
  });

  const counts = useMemo(() => {
    const resolved = issues.filter((i) => i.status === 'resolved').length;
    return { all: issues.length, unresolved: issues.length - resolved, resolved };
  }, [issues]);

  const filtered = useMemo(() => {
    if (segment === 'resolved') return issues.filter((i) => i.status === 'resolved');
    if (segment === 'unresolved') return issues.filter((i) => i.status !== 'resolved');
    return issues;
  }, [issues, segment]);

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
      <WorkerHeader title="Issues" />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
      >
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
                {s.key === 'all' || on ? (
                  <View style={[styles.segCount, on && styles.segCountOn]}>
                    <Text style={[styles.segCountText, on && styles.segCountTextOn]}>{counts[s.key]}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity
          style={styles.newBtn}
          onPress={() => navigation.navigate('MyTasksTab')}
          activeOpacity={0.85}
          {...a11yRole('button')}
        >
          <Ionicons name="alert-circle-outline" size={20} color={colors.white} />
          <Text style={styles.newBtnText}>Report a new issue</Text>
        </TouchableOpacity>
        <Text style={styles.newHint}>Open a task in My Tasks, then tap Report Issue.</Text>

        {!myGroupId ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>You are not in a worker group yet, so there are no issues to show.</Text>
          </View>
        ) : isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />
        ) : error ? (
          <ErrorMessage message={error.message} onRetry={refetch} />
        ) : filtered.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="checkmark-circle-outline" size={28} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              {segment === 'all' ? 'No issues reported yet.' : `No ${segment} issues.`}
            </Text>
          </View>
        ) : (
          <>
            {visible.map((issue) => {
              const resolved = issue.status === 'resolved';
              const eq = issue.rule?.equipment;
              const place = [eq?.group?.name, eq?.area].filter(Boolean).join(' \u2022 ');
              return (
                <View key={issue.id} style={[styles.card, resolved && styles.cardResolved]}>
                  <View style={[styles.mark, resolved ? styles.markOk : styles.markWarn]}>
                    <Ionicons
                      name={resolved ? 'checkmark' : 'alert'}
                      size={18}
                      color={resolved ? '#047857' : '#B45309'}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.cardTop}>
                      <Text style={styles.eyebrow} numberOfLines={1}>
                        {(eq?.name || 'Task').toUpperCase()}
                      </Text>
                      <IssueStatusChip status={issue.status} />
                    </View>
                    {place ? <Text style={styles.place}>{place}</Text> : null}
                    <Text style={styles.desc} numberOfLines={3}>
                      {issue.description}
                    </Text>
                    {issue.admin_remarks ? (
                      <Text style={styles.adminNote} numberOfLines={2}>
                        Admin: {issue.admin_remarks}
                      </Text>
                    ) : null}
                    <Text style={styles.date}>
                      Reported {formatDisplayDate(String(issue.reported_at || '').slice(0, 10))}
                      {formatTime(issue.reported_at) ? ` \u2022 ${formatTime(issue.reported_at)}` : ''}
                    </Text>
                    <TouchableOpacity
                      style={styles.detailsBtn}
                      onPress={() => navigation.navigate('WorkerTaskDetail', { ruleId: issue.rule_id, dueDate: issue.due_date })}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      {...a11yRole('button')}
                    >
                      <Text style={styles.detailsText}>View details</Text>
                      <Ionicons name="chevron-forward" size={16} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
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
  segments: { flexDirection: 'row', backgroundColor: '#E9EDF7', borderRadius: 14, padding: 4 },
  segBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 11,
  },
  segBtnOn: { backgroundColor: colors.white },
  segText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  segTextOn: { color: colors.dark },
  segCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: '#D5DBEA', alignItems: 'center', justifyContent: 'center' },
  segCountOn: { backgroundColor: colors.primary },
  segCountText: { fontSize: 11, fontWeight: '800', color: colors.textSecondary },
  segCountTextOn: { color: colors.white },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.primary,
  },
  newBtnText: { fontSize: 15, fontWeight: '800', color: colors.white },
  newHint: { fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: -4 },
  card: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#FFF7E6',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#FDE9BF',
  },
  cardResolved: { backgroundColor: '#F1F5F9', borderColor: colors.border },
  mark: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  markWarn: { backgroundColor: '#FDE9BF' },
  markOk: { backgroundColor: '#D1FAE5' },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  eyebrow: { flex: 1, fontSize: 11, fontWeight: '700', color: colors.textSecondary, letterSpacing: 0.4 },
  place: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  desc: { fontSize: 15, fontWeight: '700', color: colors.dark, marginTop: 6, lineHeight: 21 },
  adminNote: { fontSize: 12, color: colors.primaryDark, marginTop: 4 },
  date: { fontSize: 12, color: colors.textMuted, marginTop: 6 },
  detailsBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 8, alignSelf: 'flex-start' },
  detailsText: { fontSize: 13, fontWeight: '800', color: colors.primary },
  emptyBox: { alignItems: 'center', gap: 8, padding: 28, backgroundColor: colors.white, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  emptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
});
