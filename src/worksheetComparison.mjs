const columns = 'entity_id,branch_id,measure_key,measure,branch_timezone,previous_week_ending,selected_week_ending,target_minutes,record_group,records,previous_visits,selected_visits,previous_excess_seconds,selected_excess_seconds,net_contribution_seconds'.split(',');
export const worksheetGroups = ['all', 'increased', 'decreased', 'unchanged', 'selected_only', 'previous_only'];
export const worksheetGroupLabels = ['All records', 'Increased', 'Decreased', 'Unchanged', 'Selected week only', 'Previous week only'];
const figures = ['Records', 'Previous visits', 'Selected visits', 'Previous excess seconds', 'Selected excess seconds', 'Net contribution seconds'];
const invalid = () => new Error('Choose a complete RoofUs reconciliation CSV with all six rows.');

function readCells(source) {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\n$/, '');
  let row = [], cell = '', quoted = false, closed = false;
  const rows = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === ',' || c === '\n') {
      row.push(cell); cell = ''; closed = false;
      if (c === '\n') { rows.push(row); row = []; }
    } else if (closed || c === '\r') throw invalid();
    else if (c === '"') {
      if (cell) throw invalid();
      quoted = true;
    } else cell += c;
  }
  if (quoted) throw invalid();
  row.push(cell); rows.push(row);
  return rows;
}

function readWorksheet(source) {
  const [heading, ...rows] = readCells(source);
  if (heading.length !== columns.length || heading.some((v, i) => v !== columns[i]) || rows.length !== worksheetGroups.length) throw invalid();
  const selection = rows[0].slice(0, 8);
  const indexed = new Map();
  for (const row of rows) {
    const group = row[8];
    if (row.length !== columns.length || !worksheetGroups.includes(group) || indexed.has(group) || selection.some((v, i) => row[i] !== v || !v)) throw invalid();
    const values = row.slice(9);
    if (!values.every((v, i) => {
      if (v === '') return i > 0 && i < 5;
      return (i === 5 ? /^-?\d+$/ : /^\d+$/).test(v) && Number.isSafeInteger(Number(v));
    })) throw invalid();
    indexed.set(group, values.map(v => v === '' ? null : Number(v)));
  }
  return {selection, indexed};
}

export function compareWorksheets(savedText, currentText) {
  const saved = readWorksheet(savedText), current = readWorksheet(currentText);
  if (saved.selection.some((v, i) => v !== current.selection[i]))
    throw new Error('This worksheet belongs to a different reporting selection. Check the company, branch, measure, dates and target.');
  const differences = [];
  for (const [index, group] of worksheetGroups.entries()) {
    const before = saved.indexed.get(group), now = current.indexed.get(group);
    for (const [i, figure] of figures.entries()) {
      if (before[i] !== now[i]) differences.push({group: worksheetGroupLabels[index], figure, saved: before[i], current: now[i]});
    }
  }
  return differences;
}
