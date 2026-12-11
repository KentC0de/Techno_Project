/**
 * Site Map -> Excel (web).
 * First: one map sheet per activity, laid out like the Site_Map.xls tracker (purple banner, Area 3 | Area 2 | Area 1,
 * ROW # rulers, MVPS labels). Cleaned panels are green with the date. Then: Summary, Panels and Records.
 */
import { AREAS, ACTIVITIES } from '../lib/siteMapService';
import { downloadWorkbook } from './exportSchedule.web';

let cachedExcelJS = null;
async function getExcelJS() {
  if (cachedExcelJS) return cachedExcelJS;
  try {
    const mod = await import('exceljs');
    cachedExcelJS = mod.default || mod;
  } catch (err1) {
    const mod2 = await import('exceljs/dist/exceljs.min.js');
    cachedExcelJS = mod2.default || mod2;
  }
  return cachedExcelJS;
}

const NAVY = 'FF142D4E';
const HEAD_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
const DONE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };

function styleHeader(row) {
  row.eachCell((c) => {
    c.fill = HEAD_FILL;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  row.height = 22;
}


// ---------- Site_Map.xls layout ----------
// col_no is the Excel column (B=2 ... Y=25) and row_no is the ROW # of the tracker, so a panel goes to Excel row row_no + 13.
const MAP_ROW_OFFSET = 13;
const MAP_AREAS = [
  { area: 'Area 3', title: 'AREA 3', from: 2, to: 9 },
  { area: 'Area 2', title: 'AREA 2', from: 11, to: 17 },
  { area: 'Area 1', title: 'AREA 1', from: 19, to: 25 },
];
const RULER_COLS = [10, 18]; // J and R
// Inverter station labels printed inside the tracker (panel cell where each one sits)
const MVPS_LABELS = [
  { area: 'Area 1', row: 11, col: 19, text: 'MVPS 4 (Inv 7, 8)' },
  { area: 'Area 2', row: 24, col: 17, text: 'MVPS 2 (Inv 3, 4)' },
  { area: 'Area 1', row: 33, col: 19, text: 'MVPS 5 (Inv 9, 10)' },
  { area: 'Area 3', row: 40, col: 9, text: 'MVPS 1 (Inv 1, 2)' },
  { area: 'Area 2', row: 52, col: 17, text: 'MVPS 3 (Inv 5, 6)' },
  { area: 'Area 1', row: 59, col: 19, text: 'MVPS 6 (Inv11,12)' },
];
const PURPLE = 'FF800080';
const MAP_GREEN = 'FF92D050';
const THIN = { style: 'thin', color: { argb: 'FF000000' } };
const MEDIUM = { style: 'medium', color: { argb: 'FF000000' } };
const BOX = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'];
const shortDate = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};
const ordinal = (n) => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}TH`;
  return `${n}${({ 1: 'ST', 2: 'ND', 3: 'RD' })[n % 10] || 'TH'}`;
};

/**
 * One sheet in the Site_Map.xls format.
 * doneAt: { [cell_id]: recorded_at | null } - panels counted as cleaned (null = cleaned, no date known)
 */
function addMapSheet(wb, { name, activityLabel, cycle, cells, doneAt }) {
  const ws = wb.addWorksheet(name, {
    views: [{ showGridLines: true, zoomScale: 40 }],
    pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
  });
  const maxRow = Math.max(78, ...cells.map((c) => c.row_no));
  const lastRow = maxRow + MAP_ROW_OFFSET;

  // columns: A 8.99, B-R 13.74, S 14.49, T-Y 13.74
  ws.getColumn(1).width = 8.99;
  for (let c = 2; c <= 25; c++) ws.getColumn(c).width = c === 19 ? 14.49 : 13.74;
  for (let r = 14; r <= lastRow; r++) ws.getRow(r).height = 26;

  // title banner (row 8)
  ws.mergeCells('B8:Y8');
  const banner = ws.getCell('B8');
  banner.value = `SITE MAP\n${String(activityLabel).toUpperCase()}`;
  banner.font = { name: 'Calibri', size: 72, bold: true, color: { argb: 'FFFFFFFF' } };
  banner.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  for (let c = 2; c <= 25; c++) {
    const cell = ws.getCell(8, c);
    cell.fill = solid(PURPLE);
    cell.border = { top: MEDIUM, bottom: MEDIUM, left: c === 2 ? MEDIUM : undefined, right: c === 25 ? MEDIUM : undefined };
  }
  ws.getRow(8).height = 207;
  ws.getRow(9).height = 31.5;

  // area headers (rows 10-11) and progress line (row 12)
  ws.getRow(12).height = 24;
  MAP_AREAS.forEach((a) => {
    const areaCells = cells.filter((c) => c.area === a.area);
    const done = areaCells.filter((c) => c.id in doneAt).length;
    const pctText = areaCells.length ? Math.round((done / areaCells.length) * 1000) / 10 : 0;
    ws.mergeCells(10, a.from, 11, a.to);
    const h = ws.getCell(10, a.from);
    h.value = a.title;
    h.font = { name: 'Times New Roman', size: 26, bold: true };
    h.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let r = 10; r <= 11; r++) {
      for (let c = a.from; c <= a.to; c++) {
        ws.getCell(r, c).border = {
          top: r === 10 ? MEDIUM : undefined, bottom: r === 11 ? MEDIUM : undefined,
          left: c === a.from ? MEDIUM : undefined, right: c === a.to ? MEDIUM : undefined,
        };
      }
    }
    ws.mergeCells(12, a.from, 12, a.to);
    const p = ws.getCell(12, a.from);
    p.value = `${done} of ${areaCells.length} panels cleaned (${pctText}%)`;
    p.font = { name: 'Times New Roman', size: 14, italic: true };
    p.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  // ROW # rulers
  RULER_COLS.forEach((col) => {
    ws.getRow(13).height = 31.5;
    const head = ws.getCell(13, col);
    head.value = 'ROW #';
    head.font = { name: 'Calibri', size: 20 };
    head.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let n = 1; n <= maxRow; n++) {
      const c = ws.getCell(n + MAP_ROW_OFFSET, col);
      c.value = n;
      c.font = { name: 'Calibri', size: 20, color: { argb: 'FF000000' } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
    }
  });

  // panels
  const labelAt = {};
  MVPS_LABELS.forEach((l) => { labelAt[`${l.area}|${l.row}|${l.col}`] = l.text; });
  cells.forEach((c) => {
    if (!MAP_AREAS.some((a) => a.area === c.area)) return;
    const x = ws.getCell(c.row_no + MAP_ROW_OFFSET, c.col_no);
    x.border = BOX;
    x.alignment = { horizontal: 'center', vertical: 'middle' };
    const isDone = c.id in doneAt;
    if (isDone) x.fill = solid(MAP_GREEN);
    const label = labelAt[`${c.area}|${c.row_no}|${c.col_no}`];
    if (label) {
      x.value = label;
      x.font = { name: 'Calibri', size: 9, bold: true };
      x.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    } else if (isDone && doneAt[c.id]) {
      x.value = shortDate(doneAt[c.id]);
      x.font = { name: 'Calibri', size: 11 };
    }
  });

  // inverter labels print even where the database has no panel at that spot
  MVPS_LABELS.forEach((l) => {
    const x = ws.getCell(l.row + MAP_ROW_OFFSET, l.col);
    if (x.value) return;
    x.value = l.text;
    x.border = BOX;
    x.font = { name: 'Calibri', size: 9, bold: true };
    x.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });

  // cycle label (bottom left, red) and legend
  const labelTop = Math.max(lastRow - 17, 70);
  ws.mergeCells(labelTop, 2, labelTop + 13, 9);
  const cyc = ws.getCell(labelTop, 2);
  cyc.value = `${ordinal(cycle)} CYCLE`;
  cyc.font = { name: 'Calibri', size: 72, bold: true, color: { argb: 'FFFF0000' } };
  cyc.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  const lg = lastRow + 3;
  ws.getRow(lg).height = 30;
  ws.getRow(lg + 1).height = 30;
  const sw1 = ws.getCell(lg, 11); sw1.fill = solid(MAP_GREEN); sw1.border = BOX;
  const sw2 = ws.getCell(lg + 1, 11); sw2.border = BOX;
  ws.getCell(lg, 12).value = 'Cleaned or task approved (date shown when known)';
  ws.getCell(lg + 1, 12).value = 'Not yet cleaned';
  ws.getCell(lg, 12).font = { name: 'Calibri', size: 18 };
  ws.getCell(lg + 1, 12).font = { name: 'Calibri', size: 18 };
  ws.getCell(lg, 12).alignment = { vertical: 'middle' };
  ws.getCell(lg + 1, 12).alignment = { vertical: 'middle' };
  ws.mergeCells(lg + 3, 2, lg + 3, 25);
  const note = ws.getCell(lg + 3, 2);
  note.value = `Exported ${new Date().toLocaleString()}. Cycle ${cycle}, any round. Please update daily with date for progress tracking.`;
  note.font = { name: 'Calibri', size: 16, italic: true, color: { argb: 'FF666666' } };
  note.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.pageSetup.printArea = `A1:Z${lg + 3}`;
  return ws;
}

const pct = (done, total) => (total > 0 ? Math.round((done / total) * 1000) / 1000 : 0);
const fmtDate = (v) => (v ? new Date(v).toLocaleString() : '');

/**
 * cells, records(all activities, all cycles), targets, names {userId: name}
 * extraDone: { [activity]: string[] } panel ids counted through approved tasks (not stored as records)
 * approvedByActivity: { [activity]: { [cell_id]: 'YYYY-MM-DD' | null } } panels picked in approved tasks, for every sheet
 */
export async function exportSiteMapToExcel({
  cells = [], records = [], targets = [], names = {}, extraDone = {},
  activity = null, cycle = 1, approvedPanelIds = [], approvedByActivity = null,
}) {
  const ExcelJS = await getExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Maintenance Scheduler';
  wb.created = new Date();

  const cellById = Object.fromEntries(cells.map((c) => [c.id, c]));
  const doneSet = {}; // activity -> Set(cell_id) over all cycles and rounds
  const lastBy = {}; // activity|cell -> latest record
  const timesBy = {};
  ACTIVITIES.forEach((a) => {
    doneSet[a.value] = new Set([...(extraDone[a.value] || []), ...Object.keys((approvedByActivity && approvedByActivity[a.value]) || {})]);
  });
  records.forEach((r) => {
    if (!doneSet[r.activity]) doneSet[r.activity] = new Set();
    doneSet[r.activity].add(r.cell_id);
    const k = `${r.activity}|${r.cell_id}`;
    timesBy[k] = (timesBy[k] || 0) + 1;
    if (!lastBy[k] || new Date(r.recorded_at) > new Date(lastBy[k].recorded_at)) lastBy[k] = r;
  });
  const totalPanels = cells.length;

  // ---------- Site map sheets (Site_Map.xls format), one per activity ----------
  ACTIVITIES.forEach((a) => {
    const mine = records.filter((r) => r.activity === a.value);
    // the activity open on screen uses the chosen cycle; the others use their latest cycle with records
    const cyc = a.value === activity ? cycle : Math.max(1, ...mine.map((r) => r.cycle || 1));
    const doneAt = {};
    mine.filter((r) => r.cycle === cyc).forEach((r) => {
      if (!(r.cell_id in doneAt) || new Date(r.recorded_at) > new Date(doneAt[r.cell_id] || 0)) doneAt[r.cell_id] = r.recorded_at;
    });
    // panels a worker picked in an approved task turn green too (same panels that are green in the system)
    const approved = approvedByActivity
      ? (approvedByActivity[a.value] || {})
      : (a.value === activity ? Object.fromEntries(approvedPanelIds.map((id) => [id, null])) : {});
    Object.keys(approved).forEach((id) => { if (!(id in doneAt)) doneAt[id] = approved[id] || null; });
    addMapSheet(wb, { name: `Site Map - ${a.short}`, activityLabel: a.label, cycle: cyc, cells, doneAt });
  });

  // ---------- Summary ----------
  const sum = wb.addWorksheet('Summary');
  sum.addRow(['Site Map - Cleaning Progress']).font = { bold: true, size: 14 };
  sum.addRow([`Exported ${new Date().toLocaleString()}`]);
  sum.addRow([]);
  sum.addRow(['OVERALL PROGRESS (all cycles and rounds)']).font = { bold: true };
  styleHeader(sum.addRow(['Activity', 'Panels cleaned', 'Total panels', 'Progress', 'Cycles per year', 'Rounds per cycle', 'Target per round']));
  ACTIVITIES.forEach((a) => {
    const t = targets.find((x) => x.activity === a.value);
    const done = doneSet[a.value]?.size || 0;
    const r = sum.addRow([a.label, done, totalPanels, pct(done, totalPanels), t?.cycles_per_year || '', t?.rounds_per_cycle || '', t?.target_per_round || '']);
    r.getCell(4).numFmt = '0.0%';
  });

  sum.addRow([]);
  sum.addRow(['OVERALL PROGRESS PER AREA']).font = { bold: true };
  styleHeader(sum.addRow(['Activity', 'Area', 'Panels cleaned', 'Total panels', 'Progress']));
  ACTIVITIES.forEach((a) => {
    AREAS.forEach((area) => {
      const inArea = cells.filter((c) => c.area === area);
      const done = inArea.filter((c) => doneSet[a.value]?.has(c.id)).length;
      const r = sum.addRow([a.label, area, done, inArea.length, pct(done, inArea.length)]);
      r.getCell(5).numFmt = '0.0%';
    });
  });

  sum.addRow([]);
  sum.addRow(['PROGRESS PER CYCLE AND ROUND']).font = { bold: true };
  styleHeader(sum.addRow(['Activity', 'Cycle', 'Round', 'Panels cleaned', 'Target', 'Progress']));
  ACTIVITIES.forEach((a) => {
    const t = targets.find((x) => x.activity === a.value);
    const per = {};
    records.filter((r) => r.activity === a.value).forEach((r) => {
      const k = `${r.cycle}|${r.round}`;
      (per[k] = per[k] || new Set()).add(r.cell_id);
    });
    const cyc = t?.cycles_per_year || 1;
    const rnd = t?.rounds_per_cycle || 1;
    for (let c = 1; c <= cyc; c++) {
      for (let r = 1; r <= rnd; r++) {
        const done = per[`${c}|${r}`]?.size || 0;
        const row = sum.addRow([a.label, c, r, done, t?.target_per_round || 0, pct(done, t?.target_per_round || 0)]);
        row.getCell(6).numFmt = '0.0%';
      }
    }
  });
  sum.addRow([]);
  sum.addRow(['Counts come from cleaning records plus the panels picked in approved tasks (the same panels that are green in the Site Map).']).font = { italic: true, color: { argb: 'FF666666' } };
  sum.columns = [{ width: 28 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 18 }];

  // ---------- Panels ----------
  const pan = wb.addWorksheet('Panels');
  const head = ['Area', 'Row', 'Inverter', 'Panel'];
  ACTIVITIES.forEach((a) => head.push(`${a.short}: cleaned`, `${a.short}: times`, `${a.short}: last cleaned`));
  styleHeader(pan.addRow(head));
  const sorted = [...cells].sort((x, y) => x.area.localeCompare(y.area) || x.row_no - y.row_no || x.col_no - y.col_no);
  sorted.forEach((c) => {
    const vals = [c.area, c.row_no, c.inverter_no || '', c.label];
    ACTIVITIES.forEach((a) => {
      const done = doneSet[a.value]?.has(c.id);
      const k = `${a.value}|${c.id}`;
      vals.push(done ? 'Yes' : 'No', timesBy[k] || 0, lastBy[k] ? fmtDate(lastBy[k].recorded_at) : '');
    });
    const row = pan.addRow(vals);
    ACTIVITIES.forEach((a, i) => {
      if (doneSet[a.value]?.has(c.id)) row.getCell(5 + i * 3).fill = DONE_FILL;
    });
  });
  pan.views = [{ state: 'frozen', ySplit: 1, xSplit: 4 }];
  pan.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };
  pan.columns = head.map((h, i) => ({ width: i < 4 ? 12 : 18 }));

  // ---------- Records ----------
  const rec = wb.addWorksheet('Records');
  styleHeader(rec.addRow(['Area', 'Panel', 'Activity', 'Cycle', 'Round', 'Recorded by', 'Recorded at', 'Remarks']));
  const actLabel = Object.fromEntries(ACTIVITIES.map((a) => [a.value, a.label]));
  [...records]
    .sort((x, y) => new Date(y.recorded_at) - new Date(x.recorded_at))
    .forEach((r) => {
      const c = cellById[r.cell_id];
      rec.addRow([c?.area || '', c?.label || '', actLabel[r.activity] || r.activity, r.cycle, r.round, names[r.recorded_by] || '', fmtDate(r.recorded_at), r.remarks || '']);
    });
  rec.views = [{ state: 'frozen', ySplit: 1 }];
  rec.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 8 } };
  rec.columns = [{ width: 10 }, { width: 12 }, { width: 24 }, { width: 8 }, { width: 8 }, { width: 22 }, { width: 22 }, { width: 40 }];

  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  await downloadWorkbook(wb, `Site-Map-Cleaning-Progress-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.xlsx`);
}

export default exportSiteMapToExcel;
