// Display dates like "Nov. 10, 2026" (stored dates stay as YYYY-MM-DD).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function parts(input) {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return { y: input.getFullYear(), m: input.getMonth() + 1, d: input.getDate() };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(input));
  if (m) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  const dt = new Date(input);
  if (Number.isNaN(dt.getTime())) return null;
  return { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate() };
}

export function formatDisplayDate(input) {
  const p = parts(input);
  if (!p) return input ? String(input) : '';
  const mon = MONTHS[p.m - 1];
  return `${mon}${mon === 'May' ? '' : '.'} ${p.d}, ${p.y}`;
}

export function formatMonthYear(input) {
  const p = parts(input);
  if (!p) return '';
  return `${MONTHS_LONG[p.m - 1]} ${p.y}`;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function toDateStr(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

export { MONTHS_LONG };
