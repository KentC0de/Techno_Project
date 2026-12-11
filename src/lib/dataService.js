// Unified Data and Auth Service
// Connects to Supabase when EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY are provided.
// If unconfigured or offline, gracefully provides an in-memory & AsyncStorage backed mock store
// initialized with the exact Excel Master Maintenance Schedule data.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, isConfigured } from './supabase';
import { getAuthRedirectUrl } from './authRedirect';
import {
  formatDate,
  addDays,
  buildDueTasks,
  expandRuleDueDates,
} from '../utils/schedule';
import {
  INITIAL_CATEGORIES,
  INITIAL_GROUPS,
  INITIAL_EQUIPMENT,
  INITIAL_PROFILES,
  createDefaultRules,
} from './initialData';

const STORAGE_KEYS = {
  CATEGORIES: '@pm_categories',
  GROUPS: '@pm_groups',
  EQUIPMENT: '@pm_equipment',
  RULES: '@pm_schedule_rules',
  LOGS: '@pm_task_logs',
  PROFILES: '@pm_profiles',
  MOCK_SESSION: '@pm_mock_session',
  WORKER_SELECTION: '@pm_worker_selection',
};

// --- Mock Store Helpers ---
async function getStored(key, defaultValue) {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return defaultValue;
    return JSON.parse(raw);
  } catch (err) {
    console.warn('Storage read error:', err);
    return defaultValue;
  }
}

async function setStored(key, value) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('Storage write error:', err);
  }
}

// Initialize mock data if not yet present
export async function initializeMockDataIfNeeded() {
  const categories = await getStored(STORAGE_KEYS.CATEGORIES, null);
  if (!categories) {
    await setStored(STORAGE_KEYS.CATEGORIES, INITIAL_CATEGORIES);
    await setStored(STORAGE_KEYS.GROUPS, INITIAL_GROUPS);
    await setStored(STORAGE_KEYS.EQUIPMENT, INITIAL_EQUIPMENT);
    await setStored(STORAGE_KEYS.RULES, createDefaultRules());
    await setStored(STORAGE_KEYS.LOGS, []);
    await setStored(STORAGE_KEYS.PROFILES, INITIAL_PROFILES);
  }
}

// --- AUTH METHODS ---

export async function getCurrentUser() {
  if (isConfigured) {
    try {
      const { data: { user }, error } = await supabase.auth.getUser();
      if (error || !user) return null;

      // Fetch profile for role using maybeSingle() to handle missing rows gracefully
      const { data: profile, error: pErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();

      if (pErr) {
        console.warn('Failed to fetch profile row:', pErr.message);
      }

      return {
        id: user.id,
        email: user.email,
        full_name: profile?.full_name || user.user_metadata?.full_name || 'User',
        role: profile?.role || 'worker',
      };
    } catch (e) {
      console.warn('Failed to fetch user from Supabase:', e);
      return null;
    }
  } else {
    await initializeMockDataIfNeeded();
    const session = await getStored(STORAGE_KEYS.MOCK_SESSION, null);
    return session;
  }
}

/**
 * signIn — plain sign in without role check (kept for AuthContext.signIn compat).
 * The new screens use signInWithRoleCheck instead.
 */
export async function signIn(email, password) {
  if (isConfigured) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      throw error;
    }

    const { data: profile, error: profileErr } = await supabase
      .from('profiles')
      .select('id, full_name, role')
      .eq('id', data.user.id)
      .maybeSingle();

    return {
      id: data.user.id,
      email: data.user.email,
      full_name: profile?.full_name || data.user.user_metadata?.full_name || 'User',
      role: profile?.role || 'worker',
    };
  } else {
    await initializeMockDataIfNeeded();
    const profiles = await getStored(STORAGE_KEYS.PROFILES, INITIAL_PROFILES);
    const normalizedEmail = (email || '').toLowerCase().trim();

    let user;
    if (normalizedEmail.includes('admin')) {
      user = profiles.find((p) => p.role === 'admin') || profiles[0];
    } else {
      user = profiles.find((p) => p.role === 'worker') || profiles[1];
    }

    const sessionUser = {
      id: user.id,
      email: normalizedEmail || (user.role === 'admin' ? 'admin@solarpm.com' : 'worker@solarpm.com'),
      full_name: user.full_name,
      role: user.role,
    };

    await setStored(STORAGE_KEYS.MOCK_SESSION, sessionUser);
    return sessionUser;
  }
}

/**
 * signInWithRoleCheck — signs in and enforces role.
 * expectedRole: 'admin' | 'worker'
 * Throws an error with a user-friendly message if the role does not match.
 */
export async function signInWithRoleCheck(email, password, expectedRole) {
  if (!isConfigured) {
    throw new Error('Supabase is not configured. Please add your credentials to the .env file.');
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const msg = error.message || '';
    if (msg.includes('banned') || error.code === 'user_banned') {
      const banErr = new Error('ACCOUNT_DISABLED');
      banErr.code = 'ACCOUNT_DISABLED';
      throw banErr;
    }
    if (msg.includes('Invalid login credentials') || msg.includes('invalid_credentials')) {
      throw new Error('Wrong email or password');
    }
    if (msg.includes('Email not confirmed') || msg.includes('email_not_confirmed')) {
      throw new Error('This email is not confirmed yet. Confirm it in Supabase.');
    }
    if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('fetch') || msg.toLowerCase().includes('failed to fetch')) {
      throw new Error('Cannot reach Supabase. Check the URL and your internet.');
    }
    throw new Error(msg || 'Sign in failed. Please try again.');
  }

  // Fetch profiles row using maybeSingle() so missing profile doesn't crash silently
  const { data: profile, error: profileErr } = await supabase
    .from('profiles')
    .select('id, full_name, role, status')
    .eq('id', data.user.id)
    .maybeSingle();

  if (profileErr) {
    await supabase.auth.signOut();
    throw new Error(`Profile access error (${profileErr.code || 'RLS'}): ${profileErr.message}`);
  }

  if (!profile) {
    await supabase.auth.signOut();
    throw new Error('No profile found for this account. Ask the system owner to create it.');
  }

  if (profile.status === 'disabled') {
    await supabase.auth.signOut();
    const disErr = new Error('ACCOUNT_DISABLED');
    disErr.code = 'ACCOUNT_DISABLED';
    throw disErr;
  }

  const role = profile.role;

  if (expectedRole === 'admin' && role !== 'admin') {
    await supabase.auth.signOut();
    throw new Error('This account is not an administrator.');
  }

  if (expectedRole === 'worker' && role !== 'worker') {
    await supabase.auth.signOut();
    throw new Error('This account is for the admin website. Please sign in on the web.');
  }

  return {
    id: data.user.id,
    email: data.user.email,
    full_name: profile.full_name || data.user.user_metadata?.full_name || 'User',
    role,
  };
}

/**
 * signUp — creates a new Supabase Auth account.
 * Does NOT send role — the DB trigger / RLS handles it (workers only via app).
 */
export async function signUp(email, password, fullName) {
  if (isConfigured) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
        emailRedirectTo: getAuthRedirectUrl('/auth/confirmed'),
      },
    });
    if (error) throw error;

    // If session is null, Supabase requires email confirmation
    if (data.user && !data.session) {
      return { requiresEmailConfirmation: true, email };
    }

    return {
      id: data.user?.id,
      email: data.user?.email,
      full_name: fullName,
      role: 'worker',
    };
  } else {
    await initializeMockDataIfNeeded();
    const profiles = await getStored(STORAGE_KEYS.PROFILES, INITIAL_PROFILES);
    const newId = `user-${Date.now()}`;
    const newProfile = {
      id: newId,
      full_name: fullName || 'New Worker',
      role: 'worker',
      created_at: new Date().toISOString(),
    };
    profiles.push(newProfile);
    await setStored(STORAGE_KEYS.PROFILES, profiles);

    const sessionUser = {
      id: newId,
      email,
      full_name: newProfile.full_name,
      role: newProfile.role,
    };
    await setStored(STORAGE_KEYS.MOCK_SESSION, sessionUser);
    return sessionUser;
  }
}

export async function signOut() {
  if (isConfigured) {
    await supabase.auth.signOut();
  } else {
    await AsyncStorage.removeItem(STORAGE_KEYS.MOCK_SESSION);
  }
}

// --- DATA ACCESS METHODS ---

export async function fetchCategories() {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .order('sort_order', { ascending: true });
    if (error) throw error;
    return data || [];
  } else {
    throw new Error('Supabase is not configured.');
  }
}

export async function fetchGroups(categoryId = null) {
  if (isConfigured) {
    let query = supabase.from('groups').select('*').order('item_no', { ascending: true });
    if (categoryId) {
      query = query.eq('category_id', categoryId);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  } else {
    throw new Error('Supabase is not configured.');
  }
}

export async function fetchEquipment(groupIdOrOptions = null) {
  let groupId = null;
  let activeOnly = false;
  let includeRelations = true;

  if (typeof groupIdOrOptions === 'string') {
    groupId = groupIdOrOptions;
    activeOnly = true;
  } else if (groupIdOrOptions && typeof groupIdOrOptions === 'object') {
    groupId = groupIdOrOptions.groupId || null;
    activeOnly = groupIdOrOptions.activeOnly !== undefined ? groupIdOrOptions.activeOnly : false;
    if (groupIdOrOptions.includeRelations !== undefined) {
      includeRelations = groupIdOrOptions.includeRelations;
    }
  }

  if (isConfigured) {
    const selectQuery = includeRelations
      ? '*, group:groups(*, category:categories(*))'
      : '*';
    let query = supabase.from('equipment').select(selectQuery);
    if (activeOnly) {
      query = query.eq('is_active', true);
    }
    if (groupId) {
      query = query.eq('group_id', groupId);
    }
    const { data, error } = await query;
    if (error) throw error;
    const rows = data || [];
    // Archived equipment is hidden unless the caller asks for everything (activeOnly: false)
    return activeOnly ? rows.filter((e) => !e.is_archived) : rows;
  } else {
    throw new Error('Supabase is not configured.');
  }
}

export async function fetchScheduleRules(filter = null) {
  if (isConfigured) {
    let allRules = [];
    let page = 0;
    const pageSize = 1000;
    let hasMore = true;

    // Check if filter is string (equipmentId) or object ({ categoryId, area, equipmentId })
    let equipmentId = typeof filter === 'string' ? filter : filter?.equipmentId;
    let categoryId = typeof filter === 'object' ? filter?.categoryId : null;
    let area = typeof filter === 'object' ? filter?.area : null;

    while (hasMore) {
      let query = supabase
        .from('schedule_rules')
        .select(`
          *,
          worker_group:worker_groups(*),
          equipment:equipment(
            *,
            group:groups(
              id,
              category_id,
              item_no,
              name,
              category:categories(
                id,
                code,
                name,
                sort_order
              )
            )
          )
        `)
        .order('id', { ascending: true })
        .range(page * pageSize, (page + 1) * pageSize - 1);

      if (equipmentId) {
        query = query.eq('equipment_id', equipmentId);
      }

      const { data, error } = await query;
      if (error) {
        throw error;
      }

      if (data && data.length > 0) {
        allRules.push(...data);
        if (data.length < pageSize) {
          hasMore = false;
        } else {
          page++;
        }
      } else {
        hasMore = false;
      }
    }

    // Filter in JS for active equipment and optional category/area
    // Archived tasks and archived equipment are hidden everywhere
    let filtered = allRules.filter(
      (r) => r.equipment && r.equipment.is_active !== false && !r.equipment.is_archived && !r.is_archived
    );

    if (categoryId) {
      filtered = filtered.filter(
        (r) => r.equipment?.group?.category_id === categoryId || r.equipment?.group?.category?.id === categoryId
      );
    }

    if (area && area !== 'All') {
      filtered = filtered.filter((r) => r.equipment?.area === area);
    }

    // Attach single overdue dates that were archived, so every screen skips them
    const archivedOcc = await fetchArchivedOccurrences();
    if (archivedOcc.length > 0) {
      const byRule = new Map();
      archivedOcc.forEach((o) => {
        if (!byRule.has(o.rule_id)) byRule.set(o.rule_id, []);
        byRule.get(o.rule_id).push(o.due_date);
      });
      filtered = filtered.map((r) => (byRule.has(r.id) ? { ...r, archived_dates: byRule.get(r.id) } : r));
    }

    return filtered;
  } else {
    // If Supabase was expected, throw an explicit error rather than silently showing mock data
    throw new Error('Supabase is not configured. Check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.');
  }
}

// ---------- Archive (tasks, overdue tasks, equipment) ----------
// Archived overdue dates live in public.archived_occurrences (see docs/archive_migration_v2.sql).
// If that table does not exist yet, this returns an empty list instead of breaking the app.
export async function fetchArchivedOccurrences() {
  if (!isConfigured) return [];
  const { data, error } = await supabase
    .from('archived_occurrences')
    .select('rule_id, due_date');
  if (error) return [];
  return data || [];
}

const ARCHIVE_RULE_SELECT = `
  *,
  worker_group:worker_groups(id, name, color),
  equipment:equipment(*, group:groups(id, category_id, item_no, name, category:categories(id, code, name, sort_order)))
`;

// Everything currently archived, in three lists.
export async function fetchArchive() {
  if (!isConfigured) throw new Error('Supabase is not configured.');

  const [rulesRes, eqRes, occRes] = await Promise.all([
    supabase.from('schedule_rules').select(ARCHIVE_RULE_SELECT).eq('is_archived', true),
    supabase
      .from('equipment')
      .select('*, group:groups(id, category_id, item_no, name, category:categories(id, code, name, sort_order))')
      .eq('is_archived', true),
    supabase
      .from('archived_occurrences')
      .select(`rule_id, due_date, archived_at, rule:schedule_rules(${ARCHIVE_RULE_SELECT})`),
  ]);
  if (rulesRes.error) throw rulesRes.error;
  if (eqRes.error) throw eqRes.error;
  // A missing archived_occurrences table just means no archived overdue dates yet
  const occ = occRes.error ? [] : occRes.data || [];

  return {
    tasks: rulesRes.data || [],
    equipment: eqRes.data || [],
    overdue: occ.filter((o) => o.rule),
    overdueTableMissing: !!occRes.error,
  };
}

// Overdue (past due, no log) task dates of the last `days` days that can still be archived.
export async function fetchOverdueToArchive(days = 30) {
  const today = new Date();
  const start = formatDate(addDays(today, -days));
  const end = formatDate(addDays(today, -1));
  const [rules, logs] = await Promise.all([fetchScheduleRules(), fetchTaskLogs(start, end)]);
  return buildDueTasks(rules, logs, start, end).filter((t) => t.isOverdue);
}

export async function setScheduleRulesArchived(ids, archived) {
  if (!isConfigured) throw new Error('Supabase is not configured.');
  if (!ids || ids.length === 0) return;
  const { error } = await supabase
    .from('schedule_rules')
    .update({ is_archived: !!archived, archived_at: archived ? new Date().toISOString() : null })
    .in('id', ids);
  if (error) throw error;
}

export async function setEquipmentArchived(ids, archived) {
  if (!isConfigured) throw new Error('Supabase is not configured.');
  if (!ids || ids.length === 0) return;
  const { error } = await supabase
    .from('equipment')
    .update({ is_archived: !!archived, archived_at: archived ? new Date().toISOString() : null })
    .in('id', ids);
  if (error) throw error;
}

// items: [{ rule_id, due_date }]
export async function setOccurrencesArchived(items, archived) {
  if (!isConfigured) throw new Error('Supabase is not configured.');
  if (!items || items.length === 0) return;
  if (archived) {
    const { data: auth } = await supabase.auth.getUser();
    const rows = items.map((i) => ({
      rule_id: i.rule_id,
      due_date: i.due_date,
      archived_by: auth?.user?.id || null,
    }));
    const { error } = await supabase
      .from('archived_occurrences')
      .upsert(rows, { onConflict: 'rule_id,due_date' });
    if (error) throw error;
  } else {
    for (const i of items) {
      const { error } = await supabase
        .from('archived_occurrences')
        .delete()
        .eq('rule_id', i.rule_id)
        .eq('due_date', i.due_date);
      if (error) throw error;
    }
  }
}

// Archive / restore worker accounts (archived = status 'disabled'; they cannot log in).
export async function setUsersArchived(ids, archived) {
  if (!isConfigured) throw new Error('Supabase is not configured.');
  for (const id of ids || []) {
    const { error } = await supabase.rpc('admin_set_user_status', {
      target: id,
      new_status: archived ? 'disabled' : 'active',
      reason: null,
    });
    if (error) {
      if (error.message?.includes('function') || error.code === '42883') {
        throw new Error('Run the settings SQL in Supabase to enable account management.');
      }
      throw error;
    }
  }
}

export async function fetchAllScheduleRules() {
  return fetchScheduleRules();
}

export async function createScheduleRule(rule) {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('schedule_rules')
      .insert(rule)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    await initializeMockDataIfNeeded();
    const rules = await getStored(STORAGE_KEYS.RULES, []);
    const newRule = { id: `rule-${Date.now()}`, ...rule, created_at: new Date().toISOString() };
    rules.push(newRule);
    await setStored(STORAGE_KEYS.RULES, rules);
    return newRule;
  }
}

export async function setScheduleRuleArchived(id, archived) {
  if (!isConfigured) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('schedule_rules')
    .update({ is_archived: !!archived, archived_at: archived ? new Date().toISOString() : null })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Take a task away from its worker group. The schedule rule and all recorded logs stay,
// so the task can be assigned to another group later.
export async function unassignScheduleRule(id) {
  if (!isConfigured) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('schedule_rules')
    .update({ worker_group_id: null })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateScheduleRule(id, updates) {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('schedule_rules')
      .update(updates)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    await initializeMockDataIfNeeded();
    const rules = await getStored(STORAGE_KEYS.RULES, []);
    const idx = rules.findIndex((r) => r.id === id);
    if (idx !== -1) rules[idx] = { ...rules[idx], ...updates };
    await setStored(STORAGE_KEYS.RULES, rules);
    return rules[idx];
  }
}

export async function deleteScheduleRule(id) {
  if (isConfigured) {
    const { error } = await supabase.from('schedule_rules').delete().eq('id', id);
    if (error) throw error;
  } else {
    await initializeMockDataIfNeeded();
    let rules = await getStored(STORAGE_KEYS.RULES, []);
    rules = rules.filter((r) => r.id !== id);
    await setStored(STORAGE_KEYS.RULES, rules);
  }
}

export async function countRuleTaskLogs(ruleId) {
  if (!ruleId) return { total: 0, submitted: 0 };
  if (isConfigured) {
    const [totalRes, submittedRes] = await Promise.all([
      supabase
        .from('task_logs')
        .select('id', { count: 'exact', head: true })
        .eq('rule_id', ruleId),
      supabase
        .from('task_logs')
        .select('id', { count: 'exact', head: true })
        .eq('rule_id', ruleId)
        .eq('status', 'submitted'),
    ]);
    if (totalRes.error) throw totalRes.error;
    if (submittedRes.error) throw submittedRes.error;
    return {
      total: totalRes.count || 0,
      submitted: submittedRes.count || 0,
    };
  }
  await initializeMockDataIfNeeded();
  const logs = await getStored(STORAGE_KEYS.LOGS, []);
  const matching = logs.filter((l) => l.rule_id === ruleId);
  return {
    total: matching.length,
    submitted: matching.filter((l) => l.status === 'submitted').length,
  };
}

async function fetchInChunks(table, selectCols, column, ids) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const CHUNK_SIZE = 200;
  const results = [];
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const { data, error } = await supabase
      .from(table)
      .select(selectCols)
      .in(column, chunk);
    if (error) throw error;
    if (data && data.length > 0) {
      results.push(...data);
    }
  }
  return results;
}

/**
 * Load full context for any list of task_logs rows by their IDs,
 * independent of visible date range, selected day, filters, or equipment is_active.
 * Chunks `.in()` queries by 200 and throws errors (never swallows them).
 */
export async function loadTaskContext(logs) {
  if (!Array.isArray(logs) || logs.length === 0) return [];
  if (!isConfigured) {
    throw new Error('Supabase is not configured. Check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.');
  }

  const ruleIds = [...new Set(logs.map((l) => l.rule_id).filter(Boolean))];
  const personIds = [
    ...new Set(
      logs.flatMap((l) => [l.done_by, l.approved_by, l.reviewed_by]).filter(Boolean)
    ),
  ];

  const [rules, profiles] = await Promise.all([
    fetchInChunks(
      'schedule_rules',
      'id, frequency, start_date, end_date, weekday, notes, equipment_id, worker_group_id',
      'id',
      ruleIds
    ),
    fetchInChunks('profiles', 'id, full_name', 'id', personIds),
  ]);

  const equipmentIds = [...new Set(rules.map((r) => r.equipment_id).filter(Boolean))];
  const workerGroupIds = [...new Set(rules.map((r) => r.worker_group_id).filter(Boolean))];

  const [equipments, workerGroups] = await Promise.all([
    fetchInChunks(
      'equipment',
      'id, name, area, unit_count, group_id, is_active',
      'id',
      equipmentIds
    ),
    fetchInChunks(
      'worker_groups',
      'id, name, color, shift_label',
      'id',
      workerGroupIds
    ),
  ]);

  const groupIds = [...new Set(equipments.map((e) => e.group_id).filter(Boolean))];
  const groups = await fetchInChunks(
    'groups',
    'id, name, item_no, category_id',
    'id',
    groupIds
  );

  const categoryIds = [...new Set(groups.map((g) => g.category_id).filter(Boolean))];
  const categories = await fetchInChunks(
    'categories',
    'id, code, name',
    'id',
    categoryIds
  );

  const rulesMap = new Map(rules.map((r) => [r.id, r]));
  const equipmentsMap = new Map(equipments.map((e) => [e.id, e]));
  const groupsMap = new Map(groups.map((g) => [g.id, g]));
  const categoriesMap = new Map(categories.map((c) => [c.id, c]));
  const workerGroupsMap = new Map(workerGroups.map((wg) => [wg.id, wg]));
  const profilesMap = new Map(profiles.map((p) => [p.id, p]));

  return logs.map((log) => {
    const rule = log.rule_id ? rulesMap.get(log.rule_id) || null : null;
    const equipment = rule?.equipment_id ? equipmentsMap.get(rule.equipment_id) || null : null;
    const group = equipment?.group_id ? groupsMap.get(equipment.group_id) || null : null;
    const category = group?.category_id ? categoriesMap.get(group.category_id) || null : null;
    const workerGroup = rule?.worker_group_id ? workerGroupsMap.get(rule.worker_group_id) || null : null;
    const worker = log.done_by ? profilesMap.get(log.done_by) || null : null;
    const approverId = log.approved_by || log.reviewed_by;
    const approver = approverId ? profilesMap.get(approverId) || null : null;

    return {
      log,
      rule,
      equipment,
      group,
      category,
      workerGroup,
      worker,
      approver,
    };
  });
}

export async function fetchRuleDirect(ruleId) {
  if (!ruleId) return { data: null, error: null };
  if (!isConfigured) {
    return {
      data: null,
      error: new Error('Supabase is not configured. Check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.'),
    };
  }
  return await supabase
    .from('schedule_rules')
    .select('id, frequency, start_date, end_date, weekday, notes, equipment_id, worker_group_id')
    .eq('id', ruleId)
    .maybeSingle();
}

export async function fetchTaskLogById(logId) {
  if (!logId) return null;
  if (!isConfigured) {
    throw new Error('Supabase is not configured. Check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.');
  }
  const { data, error } = await supabase
    .from('task_logs')
    .select('*')
    .eq('id', logId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const contexts = await loadTaskContext([data]);
  return contexts[0] || null;
}

export async function deleteTaskLogById(logId) {
  if (!logId) return;
  if (isConfigured) {
    const { error } = await supabase.from('task_logs').delete().eq('id', logId);
    if (error) throw error;
  } else {
    await initializeMockDataIfNeeded();
    let logs = await getStored(STORAGE_KEYS.LOGS, []);
    logs = logs.filter((l) => l.id !== logId);
    await setStored(STORAGE_KEYS.LOGS, logs);
  }
}

export async function fetchGroupDailyReports(groupId, limit = 30) {
  if (!groupId || !isConfigured) return [];
  const { data, error } = await supabase
    .from('daily_reports')
    .select('*')
    .eq('worker_group_id', groupId)
    .order('report_date', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function submitDailyReport({ groupId, reportDate, tasksAssigned, note }) {
  if (!isConfigured) {
    throw new Error('Supabase is not configured.');
  }
  const { data, error } = await supabase.rpc('submit_daily_report', {
    p_group_id: groupId,
    p_report_date: reportDate,
    p_tasks_assigned: tasksAssigned,
    p_note: note?.trim() ? note.trim() : null,
  });
  if (error) throw error;
  return data;
}

export async function reviewDailyReport({ reportId, decision, remarks, flags = [] }) {
  if (!isConfigured) {
    throw new Error('Supabase is not configured.');
  }
  const { data, error } = await supabase.rpc('review_daily_report', {
    p_report_id: reportId,
    p_decision: decision,
    p_remarks: remarks?.trim() ? remarks.trim() : null,
    p_flags: flags,
  });
  if (error) throw error;
  return data;
}

export async function resolveTaskIssue({ logId, resolution }) {
  if (!isConfigured) {
    throw new Error('Supabase is not configured.');
  }
  const { data, error } = await supabase.rpc('resolve_task_issue', {
    p_log_id: logId,
    p_resolution: resolution?.trim() ? resolution.trim() : null,
  });
  if (error) throw error;
  return data;
}

// ---------- Issues (public.task_issues, see docs/issues_migration.sql) ----------
// An issue is reported separately from task completion: reporting one never completes the task.
export const ISSUE_STATUS_META = {
  open: { label: 'Open', tone: 'amber' },
  in_progress: { label: 'In progress', tone: 'blue' },
  resolved: { label: 'Resolved', tone: 'green' },
};

const ISSUE_SELECT = `
  *,
  reporter:profiles!task_issues_reported_by_fkey(id, full_name),
  resolver:profiles!task_issues_resolved_by_fkey(id, full_name),
  updater:profiles!task_issues_status_updated_by_fkey(id, full_name),
  worker_group:worker_groups(id, name, color),
  report:daily_reports(id, status, report_date, worker_group_id),
  rule:schedule_rules(id, frequency, notes, worker_group_id, equipment:equipment(id, name, area, group:groups(id, name, category:categories(id, code, name))))
`;

function issueTableError(error) {
  if (error?.code === '42P01' || /task_issues/.test(error?.message || '')) {
    return new Error('Issues are not set up yet. Run docs/issues_migration.sql in the Supabase SQL editor.');
  }
  return error;
}

// filters: { groupId, date, status, ruleId, dueDate, reportId }
export async function fetchIssues(filters = {}) {
  if (!isConfigured) return [];
  let q = supabase.from('task_issues').select(ISSUE_SELECT).order('reported_at', { ascending: false });
  if (filters.groupId) q = q.eq('worker_group_id', filters.groupId);
  if (filters.date) q = q.eq('due_date', filters.date);
  if (filters.from) q = q.gte('due_date', filters.from);
  if (filters.to) q = q.lte('due_date', filters.to);
  if (filters.status && filters.status !== 'all') q = q.eq('status', filters.status);
  if (filters.ruleId) q = q.eq('rule_id', filters.ruleId);
  if (filters.dueDate) q = q.eq('due_date', filters.dueDate);
  if (filters.reportId) q = q.eq('daily_report_id', filters.reportId);
  const { data, error } = await q;
  if (error) throw issueTableError(error);
  return data || [];
}

export async function fetchOpenIssueCount() {
  if (!isConfigured) return 0;
  const { count, error } = await supabase
    .from('task_issues')
    .select('id', { count: 'exact', head: true })
    .in('status', ['open', 'in_progress']);
  if (error) return 0; // table may not exist yet
  return count || 0;
}

export async function createTaskIssue({ ruleId, dueDate, groupId, description, remarks, photoPaths }) {
  if (!isConfigured) throw new Error('Supabase is not configured.');
  const text = (description || '').trim();
  if (!text) throw new Error('Please describe the issue.');
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('task_issues')
    .insert({
      rule_id: ruleId,
      due_date: dueDate,
      worker_group_id: groupId || null,
      description: text,
      remarks: remarks?.trim() ? remarks.trim() : null,
      photo_paths: Array.isArray(photoPaths) ? photoPaths.slice(0, 3) : [],
      reported_by: auth?.user?.id || null,
      status: 'open',
    })
    .select('id')
    .single();
  if (error) throw issueTableError(error);
  return data;
}

// Admin: change an issue's status and/or remarks.
export async function updateTaskIssue({ id, status, adminRemarks }) {
  if (!isConfigured) throw new Error('Supabase is not configured.');
  const patch = {};
  if (status) patch.status = status;
  if (adminRemarks !== undefined) patch.admin_remarks = adminRemarks?.trim() ? adminRemarks.trim() : null;
  const { error } = await supabase.from('task_issues').update(patch).eq('id', id);
  if (error) throw issueTableError(error);
}

export async function fetchReportDetailData({ groupId, date, reportId = null }) {
  if (!isConfigured) {
    throw new Error('Supabase is not configured.');
  }

  let resolvedGroupId = groupId || null;
  let resolvedDate = date || null;
  let report = null;

  if (reportId && (!resolvedGroupId || !resolvedDate)) {
    const { data: repById, error: repByIdErr } = await supabase
      .from('daily_reports')
      .select('*')
      .eq('id', reportId)
      .maybeSingle();
    if (repByIdErr) throw repByIdErr;
    if (repById) {
      report = repById;
      resolvedGroupId = repById.worker_group_id;
      resolvedDate = repById.report_date;
    }
  }

  if (!resolvedGroupId || !resolvedDate) {
    return {
      report: null,
      groupId: resolvedGroupId,
      reportDate: resolvedDate || formatDate(new Date()),
      workerGroup: null,
      tasks: [],
      profilesMap: new Map(),
    };
  }

  const [rulesRes, wgRes, reportRes] = await Promise.all([
    supabase
      .from('schedule_rules')
      .select('id, frequency, start_date, end_date, weekday, notes, equipment_id, worker_group_id, is_archived')
      .eq('worker_group_id', resolvedGroupId),
    supabase
      .from('worker_groups')
      .select('id, name, color, shift_label')
      .eq('id', resolvedGroupId)
      .maybeSingle(),
    report
      ? Promise.resolve({ data: report, error: null })
      : supabase
          .from('daily_reports')
          .select('*')
          .eq('worker_group_id', resolvedGroupId)
          .eq('report_date', resolvedDate)
          .maybeSingle(),
  ]);

  if (rulesRes.error) throw rulesRes.error;
  if (wgRes.error) throw wgRes.error;
  if (reportRes.error) throw reportRes.error;

  const rules = rulesRes.data || [];
  const workerGroup = wgRes.data || null;
  const finalReport = reportRes.data || null;

  const dueRules = rules.filter(
    (r) => expandRuleDueDates(r, resolvedDate, resolvedDate).length > 0
  );
  const dueRuleIds = dueRules.map((r) => r.id);

  const logs =
    dueRuleIds.length > 0
      ? await (async () => {
          const CHUNK = 200;
          const all = [];
          for (let i = 0; i < dueRuleIds.length; i += CHUNK) {
            const { data, error } = await supabase
              .from('task_logs')
              .select('*')
              .in('rule_id', dueRuleIds.slice(i, i + CHUNK))
              .eq('due_date', resolvedDate);
            if (error) throw error;
            if (data) all.push(...data);
          }
          return all;
        })()
      : [];

  const equipmentIds = [...new Set(dueRules.map((r) => r.equipment_id).filter(Boolean))];
  const personIds = [
    ...new Set(
      [
        ...logs.flatMap((l) => [l.done_by, l.approved_by, l.reviewed_by, l.issue_resolved_by]),
        finalReport?.submitted_by,
        finalReport?.reviewed_by,
      ].filter(Boolean)
    ),
  ];

  const [equipments, profiles] = await Promise.all([
    fetchInChunks('equipment', 'id, name, area, unit_count, group_id, is_active, is_archived', 'id', equipmentIds),
    fetchInChunks('profiles', 'id, full_name', 'id', personIds),
  ]);

  const groupIds = [...new Set(equipments.map((e) => e.group_id).filter(Boolean))];
  const groups = await fetchInChunks('groups', 'id, name, item_no, category_id', 'id', groupIds);

  const categoryIds = [...new Set(groups.map((g) => g.category_id).filter(Boolean))];
  const categories = await fetchInChunks('categories', 'id, code, name', 'id', categoryIds);

  const eqMap = new Map(equipments.map((e) => [e.id, e]));
  const grpMap = new Map(groups.map((g) => [g.id, g]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const profilesMap = new Map(profiles.map((p) => [p.id, p.full_name]));
  const logByRuleId = new Map(logs.map((l) => [l.rule_id, l]));

  const archivedToday = new Set(
    (await fetchArchivedOccurrences()).filter((o) => o.due_date === resolvedDate).map((o) => o.rule_id)
  );

  // Issues are separate records; if the issues table is not set up yet the report still loads
  let issues = [];
  try {
    issues = await fetchIssues({ groupId: resolvedGroupId, date: resolvedDate });
  } catch (_) {
    issues = [];
  }

  const tasks = dueRules.filter((rule) => {
    // Archived tasks / equipment / overdue dates are hidden, unless a log already exists for that day
    if (logByRuleId.get(rule.id)) return true;
    if (rule.is_archived || archivedToday.has(rule.id)) return false;
    return !eqMap.get(rule.equipment_id)?.is_archived;
  }).map((rule) => {
    const equipment = rule.equipment_id ? eqMap.get(rule.equipment_id) || null : null;
    const group = equipment?.group_id ? grpMap.get(equipment.group_id) || null : null;
    const category = group?.category_id ? catMap.get(group.category_id) || null : null;
    const log = logByRuleId.get(rule.id) || null;
    return {
      id: log?.id || `${rule.id}_${resolvedDate}`,
      rule_id: rule.id,
      due_date: resolvedDate,
      frequency: rule.frequency,
      rule,
      equipment,
      group,
      category,
      workerGroup,
      log,
      issues: issues.filter((i) => i.rule_id === rule.id),
      doneByName: log?.done_by ? profilesMap.get(log.done_by) || 'Worker' : null,
      resolvedByName: log?.issue_resolved_by ? profilesMap.get(log.issue_resolved_by) || 'Admin' : null,
    };
  });

  return {
    report: finalReport,
    groupId: resolvedGroupId,
    reportDate: resolvedDate,
    workerGroup,
    tasks,
    issues,
    profilesMap,
  };
}

export async function fetchTaskLogs(rangeStartOrRuleIds = null, rangeEnd = null) {
  if (isConfigured) {
    let allLogs = [];
    let page = 0;
    const pageSize = 1000;
    let hasMore = true;

    while (hasMore) {
      let query = supabase.from('task_logs').select('*').order('id', { ascending: true }).range(page * pageSize, (page + 1) * pageSize - 1);

      if (Array.isArray(rangeStartOrRuleIds)) {
        if (rangeStartOrRuleIds.length > 0) {
          query = query.in('rule_id', rangeStartOrRuleIds);
        }
      } else if (typeof rangeStartOrRuleIds === 'string' && typeof rangeEnd === 'string') {
        query = query.gte('due_date', rangeStartOrRuleIds).lte('due_date', rangeEnd);
      }

      const { data, error } = await query;
      if (error) {
        throw error;
      }

      if (data && data.length > 0) {
        allLogs.push(...data);
        if (data.length < pageSize) {
          hasMore = false;
        } else {
          page++;
        }
      } else {
        hasMore = false;
      }
    }

    return allLogs;
  } else {
    throw new Error('Supabase is not configured. Check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.');
  }
}

export async function upsertTaskLog(log) {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('task_logs')
      .upsert(log, { onConflict: 'rule_id,due_date' })
      .select()
      .single();
    if (error) {
      // Check for concurrent write conflict or permission notice
      if (error.code === '23505' || error.message?.includes('duplicate key') || error.message?.includes('unique constraint')) {
        throw new Error('Already completed by someone else');
      }
      throw error;
    }
    return data;
  } else {
    await initializeMockDataIfNeeded();
    const logs = await getStored(STORAGE_KEYS.LOGS, []);
    const idx = logs.findIndex(
      (l) => l.rule_id === log.rule_id && l.due_date === log.due_date
    );
    if (idx !== -1) {
      logs[idx] = { ...logs[idx], ...log };
    } else {
      logs.push({ id: `log-${Date.now()}`, ...log, done_at: new Date().toISOString() });
    }
    await setStored(STORAGE_KEYS.LOGS, logs);
    return log;
  }
}

export async function fetchProfiles() {
  if (isConfigured) {
    const { data, error } = await supabase.from('profiles').select('*').order('created_at');
    if (error) throw error;
    return data || [];
  } else {
    await initializeMockDataIfNeeded();
    return await getStored(STORAGE_KEYS.PROFILES, INITIAL_PROFILES);
  }
}

export async function updateProfile(id, updates) {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    await initializeMockDataIfNeeded();
    const profiles = await getStored(STORAGE_KEYS.PROFILES, INITIAL_PROFILES);
    const idx = profiles.findIndex((p) => p.id === id);
    if (idx !== -1) profiles[idx] = { ...profiles[idx], ...updates };
    await setStored(STORAGE_KEYS.PROFILES, profiles);
    return profiles[idx];
  }
}

export async function createEquipment(equipment) {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('equipment')
      .insert(equipment)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    await initializeMockDataIfNeeded();
    const eq = await getStored(STORAGE_KEYS.EQUIPMENT, INITIAL_EQUIPMENT);
    const newEq = { id: `eq-${Date.now()}`, is_active: true, ...equipment };
    eq.push(newEq);
    await setStored(STORAGE_KEYS.EQUIPMENT, eq);
    return newEq;
  }
}

export async function updateEquipment(id, updates) {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('equipment')
      .update(updates)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    await initializeMockDataIfNeeded();
    const eq = await getStored(STORAGE_KEYS.EQUIPMENT, INITIAL_EQUIPMENT);
    const idx = eq.findIndex((e) => e.id === id);
    if (idx !== -1) eq[idx] = { ...eq[idx], ...updates };
    await setStored(STORAGE_KEYS.EQUIPMENT, eq);
    return eq[idx];
  }
}

export async function createScheduleRules(rules) {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('schedule_rules')
      .insert(rules)
      .select();
    if (error) throw error;
    return data;
  } else {
    await initializeMockDataIfNeeded();
    const storedRules = await getStored(STORAGE_KEYS.RULES, []);
    const newItems = rules.map((r) => ({
      id: `rule-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      ...r,
      created_at: new Date().toISOString(),
    }));
    storedRules.push(...newItems);
    await setStored(STORAGE_KEYS.RULES, storedRules);
    return newItems;
  }
}

export async function createGroup(group) {
  if (isConfigured) {
    const { data, error } = await supabase
      .from('groups')
      .insert(group)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    await initializeMockDataIfNeeded();
    const groups = await getStored(STORAGE_KEYS.GROUPS, INITIAL_GROUPS);
    const newGrp = { id: `grp-${Date.now()}`, ...group };
    groups.push(newGrp);
    await setStored(STORAGE_KEYS.GROUPS, groups);
    return newGrp;
  }
}

export async function undoTaskLog(ruleId, dueDate) {
  if (isConfigured) {
    const { error } = await supabase
      .from('task_logs')
      .delete()
      .eq('rule_id', ruleId)
      .eq('due_date', dueDate);
    if (error) throw error;
  } else {
    await initializeMockDataIfNeeded();
    let logs = await getStored(STORAGE_KEYS.LOGS, []);
    logs = logs.filter((l) => !(l.rule_id === ruleId && l.due_date === dueDate));
    await setStored(STORAGE_KEYS.LOGS, logs);
  }
}

export async function updateProfileRole(id, role) {
  return updateProfile(id, { role });
}

export async function getSavedWorkerSelection(userId = null) {
  try {
    const key = userId
      ? `${STORAGE_KEYS.WORKER_SELECTION}_${userId}`
      : STORAGE_KEYS.WORKER_SELECTION;
    const res = await getStored(key, null);
    if (!res && userId) {
      // fallback to legacy key if user-specific key not yet saved
      return await getStored(STORAGE_KEYS.WORKER_SELECTION, null);
    }
    return res || null;
  } catch (err) {
    if (__DEV__) console.log('[getSavedWorkerSelection error]', err);
    return null;
  }
}

export async function saveWorkerSelection(selection, userId = null) {
  try {
    const key = userId
      ? `${STORAGE_KEYS.WORKER_SELECTION}_${userId}`
      : STORAGE_KEYS.WORKER_SELECTION;
    await setStored(key, selection);
  } catch (err) {
    if (__DEV__) console.log('[saveWorkerSelection error]', err);
  }
}
