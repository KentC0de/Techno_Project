// Turns raw activity_logs rows (action like "auth.logout") into readable text for workers.
import { formatDisplayDate } from './dateFormat';

const EXACT = {
  'auth.login': { title: 'Signed in', icon: 'log-in-outline', tone: 'blue' },
  'auth.logout': { title: 'Signed out', icon: 'log-out-outline', tone: 'slate' },
  'auth.signup': { title: 'Account created', icon: 'person-add-outline', tone: 'green' },
  'auth.password_changed': { title: 'Password changed', icon: 'key-outline', tone: 'amber' },
  'export.excel': { title: 'Exported to Excel', icon: 'download-outline', tone: 'blue' },
};

const NOUNS = {
  task_logs: { noun: 'Task', icon: 'checkbox-outline' },
  task: { noun: 'Task', icon: 'checkbox-outline' },
  daily_reports: { noun: 'Daily report', icon: 'document-text-outline' },
  daily_report: { noun: 'Daily report', icon: 'document-text-outline' },
  report: { noun: 'Daily report', icon: 'document-text-outline' },
  issues: { noun: 'Issue', icon: 'alert-circle-outline' },
  issue: { noun: 'Issue', icon: 'alert-circle-outline' },
  schedule_rules: { noun: 'Schedule', icon: 'calendar-outline' },
  schedule: { noun: 'Schedule', icon: 'calendar-outline' },
  equipment: { noun: 'Equipment', icon: 'hardware-chip-outline' },
  profiles: { noun: 'Profile', icon: 'person-outline' },
  profile: { noun: 'Profile', icon: 'person-outline' },
  cleaning_records: { noun: 'Cleaning record', icon: 'water-outline' },
  panels: { noun: 'Panels', icon: 'grid-outline' },
};

const VERBS = {
  insert: 'recorded',
  create: 'created',
  created: 'created',
  add: 'added',
  upsert: 'saved',
  save: 'saved',
  update: 'updated',
  edit: 'updated',
  delete: 'removed',
  remove: 'removed',
  archive: 'archived',
  restore: 'restored',
  submit: 'submitted',
  submitted: 'submitted',
  approve: 'approved',
  approved: 'approved',
  review: 'reviewed',
  reviewed: 'reviewed',
  return: 'returned',
  returned: 'returned',
  report: 'reported',
  resolve: 'resolved',
};

const TONES = {
  blue: { bg: '#EFF6FF', fg: '#1D4ED8' },
  green: { bg: '#ECFDF5', fg: '#047857' },
  amber: { bg: '#FFFBEB', fg: '#B45309' },
  red: { bg: '#FEF2F2', fg: '#B91C1C' },
  slate: { bg: '#F1F5F9', fg: '#475569' },
};

function titleCase(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function describeActivity(log) {
  const action = String(log?.action || '');
  let meta = EXACT[action];
  if (!meta) {
    const [head, tail = ''] = action.split('.');
    const n = NOUNS[head];
    const verb = VERBS[tail] || (tail ? tail.replace(/_/g, ' ') : 'activity');
    const noun = n ? n.noun : titleCase(head.replace(/_/g, ' ')) || 'Activity';
    const tone =
      verb === 'removed' || verb === 'archived' ? 'red'
      : verb === 'approved' || verb === 'resolved' || verb === 'recorded' || verb === 'submitted' ? 'green'
      : verb === 'returned' || verb === 'reported' ? 'amber'
      : 'blue';
    meta = { title: `${noun} ${verb}`, icon: n ? n.icon : 'ellipse-outline', tone };
  }
  const tone = TONES[meta.tone] || TONES.slate;
  const summary = (log?.summary || '').trim();
  return { title: meta.title, icon: meta.icon, bg: tone.bg, fg: tone.fg, detail: summary };
}

export function activityDayLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (same(d, now)) return 'Today';
  if (same(d, yest)) return 'Yesterday';
  return formatDisplayDate(d);
}

export function activityTimeLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
