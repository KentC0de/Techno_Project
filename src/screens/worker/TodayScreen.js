import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  AppState,
  Animated,
  Easing,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, isConfigured } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import {
  fetchScheduleRules,
  fetchTaskLogs,
  upsertTaskLog,
  fetchIssues,
  undoTaskLog,
  getSavedWorkerSelection,
  fetchCategories,
  fetchGroupDailyReports,
} from '../../lib/dataService';
import {
  formatDate,
  parseDate,
  addDays,
  getWorkWeek,
  buildDueTasks,
  expandRuleDueDates,
  computePerformance,
} from '../../utils/schedule';
import Header from '../../components/Header';
import TaskCard from '../../components/TaskCard';
import ProgressBar from '../../components/ProgressBar';
import FilterButton from '../../components/FilterButton';
import MonthDropCalendar from '../../components/MonthDropCalendar';
import RingProgress from '../../components/RingProgress';
import { formatDisplayDate } from '../../utils/dateFormat';
import Pagination from '../../components/Pagination';
import EmptyState from '../../components/EmptyState';
import LoadingSkeleton from '../../components/LoadingSkeleton';
import ErrorMessage from '../../components/ErrorMessage';
import WorkerGroupBadge from '../../components/WorkerGroupBadge';
import { useWorkerGroups } from '../../hooks/useWorkerGroups';
import { useWorkers } from '../../hooks/useWorkers';
import { useAction } from '../../hooks/useAction';
import { useToast } from '../../components/feedback';
import { getTaskState, computeTaskCounts, applyReportStatus } from '../../utils/taskStatus';
import { a11yRole } from '../../utils/a11y';
import WorkerHeader from '../../components/WorkerHeader';
import { colors, layout } from '../../theme';

const STATUS_FILTER_LABELS = {
  pending: 'Pending',
  completed: 'Completed',
  issue: 'Issues',
  submitted: 'Submitted',
  returned: 'Returned',
};

function ActiveFilterChip({ label, onRemove }) {
  return (
    <View style={filterChipStyles.chip}>
      <Text style={filterChipStyles.text} numberOfLines={1}>
        {label}
      </Text>
      <TouchableOpacity
        onPress={onRemove}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityLabel={`Remove filter ${label}`}
      >
        <Ionicons name="close" size={14} color="#1C5089" />
      </TouchableOpacity>
    </View>
  );
}

const filterChipStyles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 200,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#EAF2FA',
    borderWidth: 1,
    borderColor: '#C9DCF0',
  },
  text: { fontSize: 13, fontWeight: '600', color: '#1C5089', flexShrink: 1 },
});

export default function TodayScreen({ navigation, route }) {
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const runAction = useAction();
  const toast = useToast();

  const { groups: workerGroupsList, groupByUser, membersByGroup, refetch: refetchWorkerGroups } = useWorkerGroups();
  const { data: workerData } = useWorkers();

  // Current worker's group & teammates
  const myGroupId = user?.id ? groupByUser[user.id] : null;
  const myGroup = myGroupId ? workerGroupsList.find((g) => g.id === myGroupId) : null;
  const myTeammates = useMemo(() => {
    if (!myGroupId || !user?.id) return [];
    const memberIds = membersByGroup[myGroupId] || [];
    return memberIds
      .filter((id) => id !== user.id)
      .map((id) => (workerData?.allUsers || []).find((u) => u.id === id)?.full_name)
      .filter(Boolean);
  }, [myGroupId, membersByGroup, user?.id, workerData]);

  const [currentDateStr, setCurrentDateStr] = useState(formatDate(new Date()));
  const [selection, setSelection] = useState({
    categoryId: route?.params?.categoryId || null,
    categoryName: route?.params?.categoryName || 'All Systems',
    area: route?.params?.area || 'All',
  });

  const [refreshing, setRefreshing] = useState(false);
  const [mutatingRuleId, setMutatingRuleId] = useState(null);

  // Load categories for system filter in FilterSheet
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: fetchCategories,
    staleTime: 5 * 60 * 1000,
  });

  // Range window: past 30 days to next 14 days
  const today = new Date();
  const pastWindowStart = formatDate(addDays(today, -30));
  const futureWindowEnd = formatDate(addDays(today, 14));

  // Load rules with react-query (fetch all group tasks for worker; JS filtering applied)
  const {
    data: rawRules = [],
    isLoading: rulesLoading,
    error: rulesError,
    refetch: refetchRules,
  } = useQuery({
    queryKey: ['schedule_rules', user?.id],
    queryFn: () => fetchScheduleRules(),
    enabled: !!user?.id,
    staleTime: 15 * 1000,
    refetchInterval: 60 * 1000,
  });

  // Load task logs with react-query
  const {
    data: logs = [],
    isLoading: logsLoading,
    error: logsError,
    refetch: refetchLogs,
  } = useQuery({
    queryKey: ['task_logs', user?.id, pastWindowStart, futureWindowEnd],
    queryFn: () => fetchTaskLogs(pastWindowStart, futureWindowEnd),
    enabled: !!user?.id,
    staleTime: 15 * 1000,
    refetchInterval: 60 * 1000,
  });

  // The group's submitted reports: tasks of a submitted day must not fall back to "pending"
  const { data: groupReports = [] } = useQuery({
    queryKey: ['daily_reports', 'history', myGroupId],
    queryFn: () => fetchGroupDailyReports(myGroupId, 30),
    enabled: !!myGroupId,
    staleTime: 15 * 1000,
  });
  const reportStatusByDate = useMemo(
    () => Object.fromEntries((groupReports || []).map((r) => [r.report_date, r.status])),
    [groupReports]
  );

  const loading = rulesLoading || logsLoading;
  const error = rulesError?.message || logsError?.message || null;

  // Compute all tasks across all systems before selection filtering
  const allTasksUnfiltered = useMemo(() => {
    if (!rawRules || rawRules.length === 0) return [];
    return buildDueTasks(rawRules, logs, pastWindowStart, futureWindowEnd);
  }, [rawRules, logs, pastWindowStart, futureWindowEnd]);

  // Check saved worker selection on mount if none provided.
  // If the saved selection yields 0 tasks while allTasksUnfiltered has tasks,
  // automatically reset to "All my systems / areas" so tasks are not hidden!
  useEffect(() => {
    async function loadSaved() {
      if (!selection.categoryId) {
        try {
          const saved = await getSavedWorkerSelection(user?.id);
          if (saved && saved.categoryId) {
            setSelection({
              categoryId: saved.categoryId,
              categoryName: saved.categoryName || 'Selected System',
              area: saved.area || 'All',
            });
            return;
          }
        } catch (_) {}

        setSelection({
          categoryId: null,
          categoryName: 'All Systems',
          area: 'All',
        });
      }
    }
    loadSaved();
  }, [user?.id]);

  // Auto-reset filter if saved filter hides all tasks
  useEffect(() => {
    if (selection.categoryId && allTasksUnfiltered.length > 0) {
      const matchCount = allTasksUnfiltered.filter((t) => {
        const catMatch =
          t.equipment?.group?.category_id === selection.categoryId ||
          t.equipment?.group?.category?.id === selection.categoryId;
        const areaMatch =
          !selection.area || selection.area === 'All' || t.equipment?.area === selection.area;
        return catMatch && areaMatch;
      }).length;

      if (matchCount === 0) {
        setSelection({
          categoryId: null,
          categoryName: 'All Systems',
          area: 'All',
        });
      }
    }
  }, [allTasksUnfiltered, selection.categoryId, selection.area]);

  // When returning with new selection params
  useEffect(() => {
    if (route?.params?.categoryId) {
      setSelection({
        categoryId: route.params.categoryId,
        categoryName: route.params.categoryName || 'Selected System',
        area: route.params.area || 'All',
      });
    }
  }, [route?.params]);

  // Refetch on AppState active (foreground)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refetchWorkerGroups();
        refetchRules();
        refetchLogs();
      }
    });
    return () => subscription.remove();
  }, [refetchRules, refetchLogs, refetchWorkerGroups]);

  // Refetch on screen focus
  useFocusEffect(
    useCallback(() => {
      // Also reload the group membership, so a worker the admin just added sees the tasks right away
      refetchWorkerGroups();
      refetchRules();
      refetchLogs();
    }, [refetchRules, refetchLogs, refetchWorkerGroups])
  );

  // Apply user selection (system / area) to raw rules
  const rules = useMemo(() => {
    if (!rawRules || rawRules.length === 0) return [];
    let list = rawRules;
    if (selection.categoryId) {
      list = list.filter(
        (r) =>
          r.equipment?.group?.category_id === selection.categoryId ||
          r.equipment?.group?.category?.id === selection.categoryId
      );
    }
    if (selection.area && selection.area !== 'All') {
      list = list.filter((r) => r.equipment?.area === selection.area);
    }
    return list;
  }, [rawRules, selection.categoryId, selection.area]);

  // Compute all tasks for the filtered rules
  const allTasks = useMemo(() => {
    if (!rules || rules.length === 0) return [];
    return applyReportStatus(buildDueTasks(rules, logs, pastWindowStart, futureWindowEnd), reportStatusByDate);
  }, [rules, logs, pastWindowStart, futureWindowEnd, reportStatusByDate]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refetchWorkerGroups(), refetchRules(), refetchLogs()]);
    setRefreshing(false);
  };

  // Worker filter tabs state: 'all' | 'pending' | 'completed' | 'issue' | 'submitted' | 'returned'
  const [workerStatusFilter, setWorkerStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  // Issues reported in the visible window, shown as a small indicator on each task
  const { data: windowIssues = [] } = useQuery({
    queryKey: ['task_issues', 'window', user?.id, pastWindowStart, futureWindowEnd],
    queryFn: () => fetchIssues({ from: pastWindowStart, to: futureWindowEnd }),
    enabled: !!user?.id,
    staleTime: 15 * 1000,
  });
  const issueCountByTask = useMemo(() => {
    const m = {};
    windowIssues.forEach((i) => {
      if (i.status === 'resolved') return;
      const k = `${i.rule_id}|${i.due_date}`;
      m[k] = (m[k] || 0) + 1;
    });
    return m;
  }, [windowIssues]);

  // Collapsible overdue section (collapsed by default)
  const [overdueExpanded, setOverdueExpanded] = useState(false);

  // Collapsible groups, select mode
  const [expandedGroups, setExpandedGroups] = useState({});
  const [selectMode, setSelectMode] = useState(false);
  const [selectedTaskKeys, setSelectedTaskKeys] = useState(new Set());

  // Mutation with optimistic updates & friendly concurrent notice
  const updateLogMutation = useMutation({
    mutationFn: async ({ task, status, note, photos }) => {
      const targetResult = status === 'issue' ? 'issue' : 'completed';
      return await upsertTaskLog({
        rule_id: task.rule_id,
        due_date: task.due_date,
        status: 'draft',
        result: targetResult,
        notes: note || null,
        ...(Array.isArray(photos) ? { photo_paths: photos } : {}),
        done_by: user?.id || null,
      });
    },
    onMutate: async ({ task, status, note, photos }) => {
      setMutatingRuleId(task.rule_id);
      await queryClient.cancelQueries({ queryKey: ['task_logs'] });
      const previousLogs = queryClient.getQueryData(['task_logs', user?.id, pastWindowStart, futureWindowEnd]);

      const targetResult = status === 'issue' ? 'issue' : 'completed';

      queryClient.setQueryData(
        ['task_logs', user?.id, pastWindowStart, futureWindowEnd],
        (old = []) => {
          const filtered = old.filter(
            (l) => !(l.rule_id === task.rule_id && l.due_date === task.due_date)
          );
          return [
            ...filtered,
            {
              id: `opt-${Date.now()}`,
              rule_id: task.rule_id,
              due_date: task.due_date,
              status: 'draft',
              result: targetResult,
              notes: note || null,
              photo_paths: Array.isArray(photos) ? photos : (task.log?.photo_paths || []),
              done_by: user?.id,
              done_at: new Date().toISOString(),
            },
          ];
        }
      );

      return { previousLogs };
    },
    onError: (err, newTodo, context) => {
      if (context?.previousLogs) {
        queryClient.setQueryData(
          ['task_logs', user?.id, pastWindowStart, futureWindowEnd],
          context.previousLogs
        );
      }
      toast.error(err.message || 'Failed to update task.');
    },
    onSettled: () => {
      setMutatingRuleId(null);
      queryClient.invalidateQueries({ queryKey: ['task_logs'] });
      queryClient.invalidateQueries({ queryKey: ['taskLogs'] });
      queryClient.invalidateQueries({ queryKey: ['daily_report_detail'] });
      queryClient.invalidateQueries({ queryKey: ['daily_reports'] });
    },
  });

  const handleUpdateStatus = async (task, status, note, photos) => {
    if (mutatingRuleId) return; // double-submit prevention

    if (status === 'completed' || status === 'done') {
      try {
        await updateLogMutation.mutateAsync({ task, status: 'completed', note: note || null, photos });
        toast.success('Marked as completed', {
          actionLabel: 'Undo',
          onAction: () => handleUndoStatus(task),
        });
      } catch (_) {
        // Error toast handled in mutation onError
      }
      return;
    }

    // Issue report (called from TaskActionModal with required note)
    await updateLogMutation.mutateAsync({ task, status: 'issue', note, photos });
    toast.success('Issue reported');
  };

  // Checkbox: only a temporary (draft) state. Nothing is submitted here.
  const handleToggleComplete = async (task) => {
    if (mutatingRuleId) return; // ignore taps while a change is saving
    const dayReport = reportStatusByDate[task.due_date];
    if (task.log?.status === 'submitted' || task.log?.status === 'done' || dayReport === 'submitted' || dayReport === 'reviewed') {
      toast.error(`The daily group report for ${formatDisplayDate(task.due_date)} was already submitted, so this task is locked.`);
      return;
    }
    const isChecked = task.log?.status === 'draft';
    if (!isChecked) {
      try {
        await updateLogMutation.mutateAsync({ task, status: 'completed', note: null });
      } catch (_) {
        // error toast handled in mutation onError
      }
      return;
    }
    try {
      setMutatingRuleId(task.rule_id);
      if (isConfigured && supabase) {
        const { error: delErr } = await supabase
          .from('task_logs')
          .delete()
          .eq('rule_id', task.rule_id)
          .eq('due_date', task.due_date)
          .eq('status', 'draft');
        if (delErr) throw delErr;
      } else {
        await undoTaskLog(task.rule_id, task.due_date);
      }
      ['task_logs', 'taskLogs', 'daily_report_detail', 'daily_reports'].forEach((k) =>
        queryClient.invalidateQueries({ queryKey: [k] })
      );
    } catch (err) {
      toast.error(err?.message || 'Failed to update task.');
    } finally {
      setMutatingRuleId(null);
    }
  };

  const handleOpenTask = (task) => {
    navigation.navigate('WorkerTaskDetail', { ruleId: task.rule_id, dueDate: task.due_date });
  };

  const handleUndoStatus = (task) => {
    if (mutatingRuleId) return;

    runAction({
      confirm: {
        title: 'Remove Completion?',
        message: `Remove your draft completion for "${task.equipment?.name || 'Equipment'}" on ${formatDisplayDate(task.due_date)}?`,
        confirmText: 'Remove',
        cancelText: 'Cancel',
        tone: 'danger',
        icon: 'arrow-undo-outline',
      },
      loading: 'Removing draft...',
      action: async () => {
        if (isConfigured && supabase) {
          const { error: delErr } = await supabase
            .from('task_logs')
            .delete()
            .eq('rule_id', task.rule_id)
            .eq('due_date', task.due_date)
            .eq('status', 'draft');
          if (delErr) throw delErr;
        } else {
          await undoTaskLog(task.rule_id, task.due_date);
        }
        queryClient.invalidateQueries({ queryKey: ['task_logs'] });
        queryClient.invalidateQueries({ queryKey: ['taskLogs'] });
        queryClient.invalidateQueries({ queryKey: ['daily_report_detail'] });
        queryClient.invalidateQueries({ queryKey: ['daily_reports'] });
      },
      success: 'Draft removed. Task is now pending.',
    });
  };

  // Week strip calculation
  const weekInfo = getWorkWeek(currentDateStr);
  const todayStr = formatDate(new Date());

  // Overdue tasks: past due and still pending
  const overdueTasks = allTasks.filter(
    (t) => t.isOverdue && t.due_date < todayStr
  );

  // Selected date tasks
  const selectedDateTasks = allTasks.filter((t) => t.due_date === currentDateStr);

  const taskCounts = useMemo(() => {
    return computeTaskCounts(selectedDateTasks);
  }, [selectedDateTasks]);

  // Status Filtered Tasks
  const statusFilteredTasks = useMemo(() => {
    if (workerStatusFilter === 'all') return selectedDateTasks;
    return selectedDateTasks.filter((t) => {
      const state = getTaskState(t.due_date, t.log, todayStr);
      if (workerStatusFilter === 'pending') return state === 'pending' || state === 'overdue';
      return state === workerStatusFilter;
    });
  }, [selectedDateTasks, workerStatusFilter, todayStr]);

  // Reset page when filter changes
  useEffect(() => {
    setPage(1);
    setSelectedTaskKeys(new Set());
  }, [workerStatusFilter, currentDateStr, selection.categoryId]);

  // Build Filter sections for FilterSheet
  const filterSections = useMemo(() => {
    const sec = [
      {
        key: 'status',
        label: 'Status',
        options: [
          { value: 'all', label: `All (${selectedDateTasks.length})` },
          { value: 'pending', label: `Pending (${taskCounts.pending})` },
          { value: 'completed', label: `Completed (${taskCounts.completed})` },
          { value: 'issue', label: `Issues (${taskCounts.issue})` },
          { value: 'submitted', label: `Submitted (${taskCounts.submitted})` },
          { value: 'returned', label: `Returned (${taskCounts.returned})` },
        ],
      },
    ];

    if (categories.length > 0) {
      sec.push({
        key: 'system',
        label: 'System',
        options: [
          { value: 'ALL', label: 'All Systems' },
          ...categories.map((c) => ({
            value: c.id,
            label: `${c.code}. ${c.name}`,
          })),
        ],
      });
    }

    return sec;
  }, [selectedDateTasks.length, taskCounts, categories]);

  const filterValue = useMemo(() => {
    return {
      status: workerStatusFilter,
      system: selection.categoryId || 'ALL',
    };
  }, [workerStatusFilter, selection.categoryId]);

  const handleFilterChange = (newVal) => {
    if (newVal.status !== undefined) {
      setWorkerStatusFilter(newVal.status);
    }
    if (newVal.system !== undefined) {
      if (newVal.system === 'ALL' || newVal.system === 'all' || !newVal.system) {
        setSelection({
          categoryId: null,
          categoryName: 'All Systems',
          area: 'All',
        });
      } else {
        const cat = categories.find((c) => c.id === newVal.system);
        setSelection({
          categoryId: newVal.system,
          categoryName: cat ? `${cat.code}. ${cat.name}` : 'Selected System',
          area: 'All',
        });
      }
    }
  };

  // Group statusFilteredTasks by equipment group name
  const allGroupedEntries = useMemo(() => {
    const map = {};
    statusFilteredTasks.forEach((t) => {
      const groupName = t.group?.name || 'General Tasks';
      if (!map[groupName]) map[groupName] = [];
      map[groupName].push(t);
    });
    return Object.entries(map); // [ [groupName, tasksArray], ... ]
  }, [statusFilteredTasks]);

  // Paginate on groups (PAGE_SIZE groups per page)
  const paginatedGroupEntries = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return allGroupedEntries.slice(start, start + PAGE_SIZE);
  }, [allGroupedEntries, page]);

  const profileMap = useMemo(() => {
    if (!workerData?.allUsers) return null;
    return new Map(workerData.allUsers.map((u) => [u.id, u.full_name]));
  }, [workerData]);

  // A task is locked once its day's report is submitted, or the task itself was submitted / approved
  const isTaskLocked = (t) => {
    const dayReport = reportStatusByDate[t.due_date];
    return (
      t.log?.status === 'submitted' ||
      t.log?.status === 'done' ||
      dayReport === 'submitted' ||
      dayReport === 'reviewed'
    );
  };

  // Bulk "Mark completed": identical to ticking each checkbox. It only saves a draft check
  // (never submitted). Submitting happens only from Review Daily Group Report.
  const handleBulkMarkCompleted = async (tasksToMark) => {
    const eligible = (tasksToMark || []).filter((t) => !isTaskLocked(t) && t.log?.status !== 'draft');
    if (eligible.length === 0) {
      throw new Error('These tasks are already checked or locked.');
    }
    const results = await Promise.allSettled(
      eligible.map((t) =>
        upsertTaskLog({
          rule_id: t.rule_id,
          due_date: t.due_date,
          status: 'draft',
          result: 'completed',
          notes: null,
          done_by: user?.id || null,
        })
      )
    );
    ['task_logs', 'taskLogs', 'daily_report_detail', 'daily_reports'].forEach((k) =>
      queryClient.invalidateQueries({ queryKey: [k] })
    );
    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length > 0) {
      throw new Error(`${failed.length} of ${eligible.length} tasks could not be saved. Please try again.`);
    }
    return eligible.length;
  };

  const toggleGroupExpanded = (groupName, defaultExpanded) => {
    setExpandedGroups((prev) => {
      const current = prev[groupName] !== undefined ? prev[groupName] : defaultExpanded;
      return { ...prev, [groupName]: !current };
    });
  };

  const toggleTaskSelected = (taskKey) => {
    setSelectedTaskKeys((prev) => {
      const next = new Set(prev);
      if (next.has(taskKey)) {
        next.delete(taskKey);
      } else {
        next.add(taskKey);
      }
      return next;
    });
  };


  // Hidden tasks calculation for honesty state
  const hiddenCountByFilter = useMemo(() => {
    if (!selection.categoryId && (!selection.area || selection.area === 'All')) return 0;
    const unfilteredDue = allTasksUnfiltered.filter((t) => t.due_date === currentDateStr);
    return Math.max(0, unfilteredDue.length - selectedDateTasks.length);
  }, [allTasksUnfiltered, currentDateStr, selectedDateTasks.length, selection.categoryId, selection.area]);

  // Next upcoming task for "none due today" honesty state
  const nextUpcomingTask = useMemo(() => {
    if (selectedDateTasks.length > 0 || !rawRules || rawRules.length === 0) return null;
    let next = null;
    const rangeEnd = formatDate(addDays(new Date(), 90));
    rawRules.forEach((rule) => {
      const dates = expandRuleDueDates(rule, currentDateStr, rangeEnd);
      const futureDates = dates.filter((d) => d > currentDateStr).sort();
      if (futureDates.length > 0) {
        const firstDate = futureDates[0];
        if (!next || firstDate < next.date) {
          next = {
            date: firstDate,
            equipmentName: rule.equipment?.name || 'Equipment',
          };
        }
      }
    });
    return next;
  }, [selectedDateTasks.length, rawRules, currentDateStr]);

  const handleResetFilters = () => {
    setSelection({
      categoryId: null,
      categoryName: 'All Systems',
      area: 'All',
    });
    setWorkerStatusFilter('all');
  };

  const perf = computePerformance(selectedDateTasks);

  const [statusReason, setStatusReason] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false); // week card <-> full month calendar
  // While the calendar is open the week strip collapses (it becomes the selected row of the month grid)
  const weekAnim = useRef(new Animated.Value(0)).current; // 0 = week visible, 1 = collapsed
  const [weekH, setWeekH] = useState(null);
  useEffect(() => {
    Animated.timing(weekAnim, {
      toValue: calendarOpen ? 1 : 0,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [calendarOpen, weekAnim]);

  const doneCount = taskCounts.completed + taskCounts.submitted + taskCounts.done;
  const donePct = taskCounts.total > 0 ? Math.min(100, Math.round((doneCount / taskCounts.total) * 100)) : 0;
  // Names of tasks still to do on the selected day (shown in the top summary card)
  const pendingPreview = selectedDateTasks.filter((t) => {
    const st = getTaskState(t.due_date, t.log, todayStr);
    return st === 'pending' || st === 'overdue' || st === 'returned';
  });
  // Calm blue / slate family, so green, amber and red keep meaning done / returned / overdue
  const GROUP_TINTS = ['#EFF6FF', '#F1F5F9', '#E0F2FE', '#EEF2FF'];
  return (
    <View style={styles.screen}>
      <WorkerHeader title="Today" />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
        }
      >
        {/* Your progress: summary card + progress ring */}
        <View style={styles.progressHead}>
          <Text style={styles.progressTitle}>Your progress task</Text>
          {myGroup ? (
            <View style={styles.progressGroupPill}>
              <View style={[styles.heroGroupDot, { backgroundColor: myGroup.color || colors.primary }]} />
              <Text style={styles.progressGroupText} numberOfLines={1}>
                {myGroup.name}
                {myGroup.shift_start && myGroup.shift_end
                  ? ` \u2022 ${myGroup.shift_start.slice(0, 5)}-${myGroup.shift_end.slice(0, 5)}`
                  : ''}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.progressRow}>
          <View style={[styles.progressCard, styles.progressCardList]}>
            <View style={styles.progressCardTop}>
              <Text style={styles.progressCaption}>Tasks today</Text>
              <Text style={styles.progressCount}>{taskCounts.total}</Text>
            </View>
            {pendingPreview.length === 0 ? (
              <Text style={styles.progressEmpty}>
                {taskCounts.total === 0 ? 'No tasks for this day.' : 'All tasks are checked.'}
              </Text>
            ) : (
              <>
                {pendingPreview.slice(0, 4).map((t) => (
                  <Text key={`${t.rule_id}__${t.due_date}`} style={styles.progressItem} numberOfLines={1}>
                    {'\u2022'} {t.equipment?.name || 'Task'}
                  </Text>
                ))}
                {pendingPreview.length > 4 ? (
                  <Text style={styles.progressMore}>+{pendingPreview.length - 4} more</Text>
                ) : null}
              </>
            )}
          </View>
          <View style={[styles.progressCard, styles.progressCardRing]}>
            <RingProgress percent={donePct} size={96} thickness={11} color="#047857" track="#D1FAE5" />
            <Text style={styles.ringTitle}>My Progress Task</Text>
            <Text style={styles.ringSub}>
              {doneCount} out of {taskCounts.total} task{taskCounts.total === 1 ? '' : 's'} done
            </Text>
          </View>
        </View>

        {/* Progress + actions: one aligned row */}
        <View style={styles.progressActionRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>List task</Text>
          </View>
          {statusFilteredTasks.length > 0 && (
            <TouchableOpacity
              style={[styles.selectModeBtn, selectMode && styles.selectModeBtnOn]}
              onPress={() => {
                if (!selectMode) {
                  const open = {};
                  allGroupedEntries.forEach(([name]) => {
                    open[name] = true;
                  });
                  setExpandedGroups((prev) => ({ ...prev, ...open }));
                }
                setSelectMode((prev) => !prev);
                setSelectedTaskKeys(new Set());
              }}
              activeOpacity={0.8}
              {...a11yRole('button')}
            >
              <Ionicons
                name={selectMode ? 'close' : 'checkbox-outline'}
                size={16}
                color={selectMode ? colors.white : colors.textPrimary}
              />
              <Text style={[styles.selectModeBtnText, selectMode && { color: colors.white }]}>
                {selectMode ? 'Cancel' : 'Select'}
              </Text>
            </TouchableOpacity>
          )}
          <FilterButton
            sections={filterSections}
            value={filterValue}
            onChange={handleFilterChange}
            resultCount={statusFilteredTasks.length}
            showChips={false}
            compact
          />
        </View>

        {/* This Week (Mon-Sun compact strip) */}
        <View style={styles.weekStripContainer}>
          <Animated.View
            style={
              weekH == null
                ? null
                : {
                    height: weekAnim.interpolate({ inputRange: [0, 1], outputRange: [weekH, 0] }),
                    opacity: weekAnim.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0, 0] }),
                    overflow: 'hidden',
                  }
            }
            pointerEvents={calendarOpen ? 'none' : 'auto'}
          >
          <View
            style={styles.weekStrip}
            onLayout={(e) => {
              if (weekH == null && !calendarOpen) setWeekH(e.nativeEvent.layout.height);
            }}
          >
            {weekInfo.days.map((day) => {
              const isSelected = day.date === currentDateStr;
              return (
                <TouchableOpacity
                  key={day.date}
                  style={[
                    styles.dayPill,
                    isSelected && styles.dayPillSelected,
                    day.isToday && !isSelected && styles.dayPillToday,
                  ]}
                  onPress={() => setCurrentDateStr(day.date)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.dayShort,
                      isSelected && styles.dayShortSelected,
                    ]}
                  >
                    {day.shortLabel}
                  </Text>
                  <Text
                    style={[
                      styles.dayNum,
                      isSelected && styles.dayNumSelected,
                    ]}
                  >
                    {day.dayNumber}
                  </Text>
                  {day.isToday && (
                    <View
                      style={[
                        styles.todayDot,
                        isSelected && { backgroundColor: colors.white },
                      ]}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[styles.calToggle, calendarOpen && styles.calToggleOn]}
              onPress={() => setCalendarOpen((v) => !v)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={calendarOpen ? 'Hide full calendar' : 'Show full calendar'}
              accessibilityState={{ expanded: calendarOpen }}
            >
              <Ionicons
                name={calendarOpen ? 'chevron-up' : 'calendar-outline'}
                size={18}
                color={calendarOpen ? '#FFFFFF' : '#142D4E'}
              />
            </TouchableOpacity>
          </View>
          </Animated.View>
          <MonthDropCalendar
            expanded={calendarOpen}
            value={currentDateStr}
            onSelect={(d) => setCurrentDateStr(d)}
            onClose={() => setCalendarOpen(false)}
          />
        </View>

        {!myGroup ? (
          <View style={styles.noGroupBanner}>
            <Ionicons name="information-circle-outline" size={16} color="#1C5089" />
            <Text style={styles.noGroupBannerText}>Not in a worker group. Ask your admin.</Text>
          </View>
        ) : null}

        {reportStatusByDate[currentDateStr] === 'submitted' || reportStatusByDate[currentDateStr] === 'reviewed' ? (
          <View style={styles.lockNote}>
            <Ionicons name="lock-closed-outline" size={14} color={colors.textSecondary} />
            <Text style={styles.lockNoteText}>The report for this date is already submitted, so its tasks are locked.</Text>
          </View>
        ) : null}

        {workerStatusFilter !== 'all' || selection.categoryId ? (
          <View style={styles.activeFilterRow}>
            {workerStatusFilter !== 'all' ? (
              <ActiveFilterChip
                label={STATUS_FILTER_LABELS[workerStatusFilter] || workerStatusFilter}
                onRemove={() => setWorkerStatusFilter('all')}
              />
            ) : null}
            {selection.categoryId ? (
              <ActiveFilterChip
                label={selection.categoryName}
                onRemove={() => handleFilterChange({ status: workerStatusFilter, system: 'ALL' })}
              />
            ) : null}
            <TouchableOpacity onPress={handleResetFilters} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={styles.clearFiltersText}>Clear</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Loading / Error states */}
        {loading && !refreshing ? (
          <LoadingSkeleton message="Loading today's maintenance schedule..." />
        ) : error ? (
          <ErrorMessage
            message={error}
            onRetry={() => { refetchRules(); refetchLogs(); }}
          />
        ) : (
          <>
            {/* OVERDUE TASKS SECTION (Collapsed by default with count badge) */}
            {overdueTasks.length > 0 && (
              <View style={styles.overdueSection}>
                <TouchableOpacity
                  style={styles.overdueHeaderTouch}
                  onPress={() => setOverdueExpanded((prev) => !prev)}
                  activeOpacity={0.7}
                  {...a11yRole('button')}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="warning" size={18} color={colors.danger} />
                    <Text style={styles.overdueTitle}>Overdue Tasks</Text>
                    <View style={styles.overdueCountBadge}>
                      <Text style={styles.overdueCountBadgeText}>{overdueTasks.length}</Text>
                    </View>
                  </View>
                  <Ionicons
                    name={overdueExpanded ? 'chevron-down' : 'chevron-forward'}
                    size={16}
                    color={colors.danger}
                  />
                </TouchableOpacity>

                {overdueExpanded && (
                  <View style={{ marginTop: 8 }}>
                    {overdueTasks.map((task) => (
                      <TaskCard
                        key={`overdue-${task.id}`}
                        task={task}
                        onToggleComplete={handleToggleComplete}
                        openIssueCount={issueCountByTask[`${task.rule_id}|${task.due_date}`] || 0}
                        onOpen={handleOpenTask}
                        currentUserId={user?.id}
                      />
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* Honest Empty States */}
            {!myGroupId ? (
              <EmptyState
                title="No group yet"
                message="Contact your admin."
                icon="people-outline"
              />
            ) : rawRules.length === 0 ? (
              <EmptyState
                title="No tasks yet"
                message="Nothing assigned yet."
                icon="calendar-outline"
              />
            ) : rules.length === 0 ? (
              <EmptyState
                title="Hidden by filter"
                message="No match for this filter."
                icon="filter-outline"
                actionLabel="Show all my tasks"
                onAction={handleResetFilters}
              />
            ) : selectedDateTasks.length === 0 ? (
              hiddenCountByFilter > 0 ? (
                <EmptyState
                  title="Hidden by filter"
                  message={`${hiddenCountByFilter} hidden by filter.`}
                  icon="funnel-outline"
                  actionLabel="Show all my tasks"
                  onAction={handleResetFilters}
                />
              ) : (
                <EmptyState
                  title="No tasks due today"
                  message={
                    nextUpcomingTask
                      ? `Next: ${nextUpcomingTask.equipmentName}, ${formatDisplayDate(nextUpcomingTask.date)}`
                      : 'All up to date.'
                  }
                  icon="checkmark-done-circle-outline"
                  actionLabel="Change filter"
                  onAction={() => navigation.navigate('ChooseWorkTab', { isChangingWork: true })}
                />
              )
            ) : statusFilteredTasks.length === 0 ? (
              <EmptyState
                title={`No ${workerStatusFilter} tasks`}
                message="Try another filter."
                icon="filter-outline"
                actionLabel="View all tasks"
                onAction={() => setWorkerStatusFilter('all')}
              />
            ) : (
              <>
                <View style={styles.listPanel}>
                {paginatedGroupEntries.map(([groupName, tasksInGroup], groupIdx) => {
                  const pendingInGroup = tasksInGroup.filter((t) => {
                    const st = getTaskState(t.due_date, t.log, todayStr);
                    return st === 'pending' || st === 'overdue' || st === 'returned';
                  });
                  const completedInGroup = tasksInGroup.filter((t) => {
                    const st = getTaskState(t.due_date, t.log, todayStr);
                    return st === 'completed' || st === 'issue' || st === 'submitted' || st === 'done';
                  });
                  const defaultExpanded = false; // Collapsed by default
                  const isExpanded = expandedGroups[groupName] !== undefined
                    ? expandedGroups[groupName]
                    : defaultExpanded;

                  return (
                    <View key={groupName} style={styles.groupContainer}>
                      {/* Equipment-group header: one line: icon, group name, short progress "4/6" and chevron */}
                      <TouchableOpacity
                        style={styles.groupHeaderBar}
                        onPress={() => toggleGroupExpanded(groupName, defaultExpanded)}
                        activeOpacity={0.8}
                        {...a11yRole('button')}
                      >
                        <Ionicons
                          name={isExpanded ? 'caret-down' : 'caret-forward'}
                          size={14}
                          color={colors.dark}
                          style={{ marginRight: 8 }}
                        />
                        <Text style={styles.groupHeaderTitle} numberOfLines={1} ellipsizeMode="tail">
                          {groupName}
                        </Text>
                        <View style={styles.groupCountPill}>
                          <Text style={styles.groupHeaderProgressShort}>
                            {completedInGroup.length}/{tasksInGroup.length}
                          </Text>
                        </View>
                        {pendingInGroup.length > 0 && (
                          <TouchableOpacity
                            style={styles.markAllBtn}
                            onPress={() => {
                              runAction({
                                confirm: {
                                  title: 'Mark All Completed?',
                                  message: `Check all ${pendingInGroup.length} pending task${pendingInGroup.length === 1 ? '' : 's'} in "${groupName}" as completed? They are only checked for now. Nothing is submitted until you press Submit in Review Daily Group Report.`,
                                  confirmText: 'Mark All',
                                  cancelText: 'Cancel',
                                  tone: 'default',
                                  icon: 'checkmark-done-outline',
                                },
                                loading: 'Marking tasks...',
                                action: () => handleBulkMarkCompleted(pendingInGroup),
                                success: 'Checked as completed. Submit from Review Daily Group Report.',
                              });
                            }}
                            activeOpacity={0.8}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            {...a11yRole('button')}
                          >
                            <Ionicons name="checkmark-done-outline" size={14} color={colors.primary} />
                            <Text style={styles.markAllBtnText}>Mark all</Text>
                          </TouchableOpacity>
                        )}
                      </TouchableOpacity>

                      {/* Task cards (collapsible) */}
                      {isExpanded ? <View style={styles.groupRows}>{tasksInGroup.map((task) => {
                        const taskKey = `${task.rule_id}__${task.due_date}`;
                        const isSelected = selectedTaskKeys.has(taskKey);
                        return (
                          <View key={task.id} style={styles.taskCardWrapper}>
                            <View style={{ flex: 1 }}>
                              <TaskCard
                                task={task}
                                onToggleComplete={handleToggleComplete}
                                selectMode={selectMode}
                                selected={isSelected}
                                selectLocked={isTaskLocked(task)}
                                onToggleSelect={() => toggleTaskSelected(taskKey)}
                        openIssueCount={issueCountByTask[`${task.rule_id}|${task.due_date}`] || 0}
                                onOpen={handleOpenTask}
                                currentUserId={user?.id}
                                profileMap={profileMap}
                                tint={GROUP_TINTS[(groupIdx + (page - 1) * PAGE_SIZE) % GROUP_TINTS.length]}
                              />
                            </View>
                          </View>
                        );
                      })}</View> : null}
                    </View>
                  );
                })}

                {/* Group-level pagination */}
                {allGroupedEntries.length > PAGE_SIZE && (
                  <View style={{ marginTop: 8, marginBottom: 16 }}>
                    <Pagination
                      currentPage={page}
                      totalItems={allGroupedEntries.length}
                      pageSize={PAGE_SIZE}
                      onPageChange={setPage}
                    />
                  </View>
                )}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* Select mode bar: select all, then check them as completed (draft only, never submitted) */}
      {selectMode && (
        <View style={styles.bulkActionBar}>
          <View style={styles.bulkTopRow}>
            <TouchableOpacity
              onPress={() => {
                const selectable = statusFilteredTasks.filter((t) => !isTaskLocked(t));
                const allOn = selectable.length > 0 && selectable.every((t) => selectedTaskKeys.has(`${t.rule_id}__${t.due_date}`));
                setSelectedTaskKeys(
                  allOn ? new Set() : new Set(selectable.map((t) => `${t.rule_id}__${t.due_date}`))
                );
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              {...a11yRole('button')}
            >
              <Text style={styles.bulkSelectAll}>Select all</Text>
            </TouchableOpacity>
            <Text style={styles.bulkActionText}>{selectedTaskKeys.size} selected</Text>
          </View>
          <Text style={styles.bulkHint}>
            Selecting only checks tasks as completed. Submit from Review Daily Group Report.
          </Text>
          <View style={styles.bulkBtnRow}>
            <TouchableOpacity
              style={[styles.bulkMarkBtn, selectedTaskKeys.size === 0 && { opacity: 0.4 }]}
              disabled={selectedTaskKeys.size === 0}
              onPress={() => {
                const tasksToMark = statusFilteredTasks.filter((t) =>
                  selectedTaskKeys.has(`${t.rule_id}__${t.due_date}`)
                );
                runAction({
                  confirm: {
                    title: 'Mark Selected Completed?',
                    message: `Check ${tasksToMark.length} selected task${tasksToMark.length === 1 ? '' : 's'} as completed? They will appear in Review Daily Group Report. Nothing is submitted yet.`,
                    confirmText: 'Mark Completed',
                    cancelText: 'Cancel',
                    tone: 'default',
                    icon: 'checkmark-done-outline',
                  },
                  loading: 'Marking tasks...',
                  action: async () => {
                    await handleBulkMarkCompleted(tasksToMark);
                    setSelectMode(false);
                    setSelectedTaskKeys(new Set());
                  },
                  success: 'Checked as completed. Submit from Review Daily Group Report.',
                });
              }}
              activeOpacity={0.85}
              {...a11yRole('button')}
            >
              <Ionicons name="checkmark-done-outline" size={16} color={colors.white} />
              <Text style={styles.bulkMarkBtnText}>Mark {selectedTaskKeys.size} completed</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.bulkCancelBtn}
              onPress={() => {
                setSelectMode(false);
                setSelectedTaskKeys(new Set());
              }}
              activeOpacity={0.8}
              {...a11yRole('button')}
            >
              <Text style={styles.bulkCancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

    </View>
  );
}

const styles = StyleSheet.create({
  progressHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  progressTitle: { fontSize: 17, fontWeight: '800', color: colors.dark },
  progressGroupPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: '62%',
  },
  progressGroupText: { color: colors.dark, fontSize: 12, fontWeight: '700' },
  progressRow: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  progressCard: { borderRadius: 20, padding: 14 },
  progressCardList: { flex: 1.15, backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#DBEAFE', minHeight: 170 },
  progressCardRing: { flex: 1, backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#D1FAE5', alignItems: 'center', justifyContent: 'center', gap: 6 },
  progressCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  progressIconBox: { width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.8)', alignItems: 'center', justifyContent: 'center' },
  progressCaption: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  progressCount: { fontSize: 24, fontWeight: '800', color: colors.dark },
  progressItem: { fontSize: 13, fontWeight: '600', color: colors.dark, marginBottom: 6 },
  progressMore: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  progressEmpty: { fontSize: 13, color: colors.textSecondary },
  ringTitle: { fontSize: 14, fontWeight: '800', color: colors.dark, marginTop: 4 },
  ringSub: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
  listPanel: {
    paddingTop: 2,
    paddingBottom: 6,
  },
  calToggle: {
    width: 36,
    alignSelf: 'center',
    height: 36,
    marginLeft: 4,
    borderRadius: 12,
    backgroundColor: '#EEF3F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calToggleOn: { backgroundColor: '#142D4E' },
  groupRows: { paddingLeft: 6, paddingBottom: 6 },
  groupCountPill: {
    backgroundColor: '#F1F4F8',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#E9EEF4',
    borderRadius: 999,
    padding: 4,
    marginBottom: 12,
  },
  segmentBtn: { flex: 1, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segmentBtnOn: { backgroundColor: '#142D4E' },
  segmentText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  segmentTextOn: { color: '#FFFFFF' },
  lockNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EEF3F9',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
  },
  lockNoteText: { flex: 1, fontSize: 12, color: colors.textSecondary },
  greetBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: colors.background,
  },
  greetAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.dark,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  greetAvatarText: { color: colors.white, fontSize: 18, fontWeight: '800' },
  greetTextWrap: { flex: 1 },
  greetHello: { fontSize: 14, color: colors.textSecondary },
  greetName: { fontSize: 18, fontWeight: '800', color: colors.dark },
  greetBell: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#EEF3F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  workerBellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#DC2626',
    borderWidth: 2,
    borderColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workerBellBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', lineHeight: 12 },
  heroCard: {
    backgroundColor: '#142D4E',
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start' },
  heroLabel: { fontSize: 14, color: '#D1D5DB' },
  heroBig: { fontSize: 36, fontWeight: '800', color: '#FFFFFF', marginTop: 2 },
  heroBigSub: { fontSize: 20, fontWeight: '600', color: '#9CA3AF' },
  heroGroupPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 150,
  },
  heroGroupDot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  heroGroupText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  heroTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginTop: 14,
    overflow: 'hidden',
  },
  heroFill: { height: 6, borderRadius: 3, backgroundColor: '#2563A6' },
  heroBottom: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  heroMeta: { fontSize: 14, color: '#D1D5DB' },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  monthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  monthText: { fontSize: 15, fontWeight: '800', color: colors.dark },
  monthTodayLink: { fontSize: 13, fontWeight: '700', color: colors.primary },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: colors.dark },
  compactGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  activeFilterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  clearFiltersText: { fontSize: 13, fontWeight: '700', color: colors.primary, paddingHorizontal: 4 },
  progressActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  stickyReportBar: {
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 16,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stickyReportInfo: {
    flex: 1,
  },
  stickyReportTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.dark,
  },
  stickyReportSub: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  stickyReportBtn: {
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 12,
    paddingRight: 12,
  },
  stickyReportBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.white,
  },
  slimTopBar: {
    backgroundColor: colors.dark,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#262626',
  },
  slimLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  slimLogo: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  systemChip: {
    backgroundColor: '#1B3A63',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    maxWidth: '75%',
  },
  systemChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryLight,
  },
  dotTouch: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusDotOnly: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  pageHeadingSection: {
    marginBottom: 16,
  },
  pageTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.dark,
    letterSpacing: -0.5,
  },
  pageSubtitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primaryDark || '#1C5089',
    marginTop: 2,
  },
  content: {
    padding: 16,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: 40,
  },
  changeWorkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  changeWorkText: {
    color: colors.white,
    fontWeight: '700',
    fontSize: 12,
    marginLeft: 4,
  },
  quickDateRow: {
    flexDirection: 'row',
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  quickDateBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
    minHeight: layout.minTouchTarget,
    justifyContent: 'center',
  },
  quickDateActive: {
    backgroundColor: colors.dark,
  },
  quickDateText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  quickDateTextActive: {
    color: colors.white,
  },
  teamInfoBanner: {
    backgroundColor: '#F5F7FA',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 12,
    gap: 6,
  },
  shiftHintText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  teammatesText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  noGroupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F5F9FD',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C9DCF0',
    padding: 10,
    marginBottom: 12,
  },
  noGroupBannerText: {
    flex: 1,
    fontSize: 11,
    color: '#1C5089',
    fontWeight: '600',
  },
  weekStripContainer: {
    marginBottom: 14,
    backgroundColor: colors.white,
    borderRadius: 22,
    padding: 8,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  stripLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  weekStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 2,
  },
  dayPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: 'transparent',
    minHeight: 68,
    justifyContent: 'center',
  },
  dayPillToday: {
    backgroundColor: 'transparent',
  },
  dayPillSelected: {
    backgroundColor: 'transparent',
  },
  dayShort: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  dayShortSelected: {
    color: colors.dark,
    fontWeight: '800',
  },
  dayNum: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.dark,
    width: 34,
    height: 34,
    lineHeight: 34,
    textAlign: 'center',
    borderRadius: 17,
    overflow: 'hidden',
    backgroundColor: '#F1F4F8',
  },
  dayNumSelected: {
    color: colors.white,
    backgroundColor: '#142D4E',
  },
  todayDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#2563A6',
    marginTop: 4,
  },
  overdueSection: {
    backgroundColor: '#FFF5F5',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 14,
    padding: 14,
    marginBottom: 20,
  },
  overdueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  overdueTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.danger,
    marginLeft: 6,
  },
  overdueNotice: {
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionHeading: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.dark,
  },
  taskCountText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  groupContainer: {
    marginBottom: 6,
  },
  groupHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 10,
    minHeight: 44,
  },
  groupHeaderTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: colors.dark,
  },
  groupHeaderSub: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
    marginTop: 1,
  },
  groupHeaderCount: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
    marginLeft: 6,
  },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EEF3F9',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginLeft: 8,
  },
  markAllBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#142D4E',
    marginLeft: 3,
  },
  selectModeBtn: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selectModeBtnOn: {
    backgroundColor: '#142D4E',
    borderColor: '#142D4E',
  },
  selectModeBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  taskCardWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  checkboxOuter: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    marginRight: 8,
  },
  checkboxOuterSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  submitBar: {
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: '#E4E4E7',
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 16,
    paddingRight: 16,
  },
  submitBarBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitBarBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.white,
  },
  bulkActionBar: {
    backgroundColor: colors.dark,
    paddingTop: 12,
    paddingBottom: 14,
    paddingHorizontal: 16,
  },
  bulkActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.white,
  },
  bulkTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bulkSelectAll: { fontSize: 13, fontWeight: '800', color: '#93C5FD' },
  bulkHint: { fontSize: 11, color: '#94A3B8', marginTop: 4, marginBottom: 10 },
  bulkBtnRow: { flexDirection: 'row', alignItems: 'center' },
  bulkMarkBtn: {
    flex: 1,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 8,
  },
  bulkMarkBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.white,
    marginLeft: 5,
  },
  bulkCancelBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  bulkCancelBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
  },
  oneLineProgressCard: {
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
  },
  oneLineProgressText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  progressTrackCompact: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFillCompact: {
    height: '100%',
    backgroundColor: colors.primary,
    borderRadius: 3,
  },
  filterBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    minHeight: 44,
  },
  taskCountMuted: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  overdueHeaderTouch: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  overdueCountBadge: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
  },
  overdueCountBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.danger,
  },
  groupHeaderProgressShort: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  filterChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
    flexWrap: 'wrap',
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#F4F4F5',
    borderWidth: 1,
    borderColor: '#E4E4E7',
  },
  filterChipActive: {
    backgroundColor: '#EAF2FA',
    borderColor: '#2563A6',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#52525B',
  },
  filterChipTextActive: {
    color: '#1C5089',
    fontWeight: '700',
  },
});

