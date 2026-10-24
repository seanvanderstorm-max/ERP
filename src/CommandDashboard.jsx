import React, { useMemo, useState, useId } from 'react';
import { ArrowRight, ChevronDown, Clock3, Download, MoreVertical, Plus, Sparkles, Check, ExternalLink } from 'lucide-react';
import { createDemoState, executeCommand, summarize, trialBalance } from './lib/ledger.mjs';
import './dashboard.css';

const COLORS = { revenue: '#2BC4C9', expenses: '#F2C14E', green: '#3DDC97', purple: '#8580F6', red: '#FF6B6B' };
const usd = (cents = 0, fraction = false) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: fraction ? 2 : 0 }).format(cents / 100);
const shortUsd = cents => Math.abs(cents) >= 100000 ? `${cents < 0 ? '−' : ''}$${(Math.abs(cents) / 100000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k` : usd(cents);
const phases = { deposit: 'Deposit', materials: 'Materials', subcontract: 'Subcontract', labor: 'Labor', approveChange: 'Change', completeInvoice: 'Invoice', applyDeposit: 'Applied', collect: 'Collected', reconcile: 'Reconciled', lockPeriod: 'Closed', reverse: 'Reversed' };
const workflowTypes = ['deposit', 'materials', 'subcontract', 'labor', 'approveChange', 'completeInvoice', 'applyDeposit', 'collect', 'reconcile'];

function closeChecks(ledger, summary) {
  return [
    ['Journal balanced', trialBalance(ledger).reduce((total, row) => total + row.debit - row.credit, 0) === 0],
    ['Deposits applied', summary.deposits === 0 && summary.billed > 0],
    ['Receivables cleared', summary.ar === 0 && summary.billed > 0],
    ['Bank reconciled', summary.reconciled],
    ['Supplier AP confirmed', summary.ap === 1200000],
    ['Payroll clearing confirmed', summary.payroll === 500000],
  ];
}

function remainingActions(ledger, summary) {
  return workflowTypes.filter(type => type === 'reconcile' ? !summary.reconciled : !ledger.documents.some(doc => doc.type === type && !ledger.journal.some(entry => entry.reversalOf && entry.reversalOf === doc.journalEntryId))).length;
}

function snapshotsFrom(commands, ledger) {
  let state = createDemoState();
  const snapshots = [{ label: 'Signed', summary: summarize(state), state }];
  for (const command of commands || []) {
    try {
      state = executeCommand(state, command);
      snapshots.push({ label: phases[command.type] || 'Updated', summary: summarize(state), state });
    } catch {
      // Preserve a useful view if a recovered command history cannot be replayed.
      return [{ label: 'Current', summary: summarize(ledger), state: ledger }];
    }
  }
  if (state.revision !== ledger.revision) return [{ label: 'Current', summary: summarize(ledger), state: ledger }];
  return snapshots;
}

// Horizontal cubic handles keep the line between adjacent recorded values.
function curve(points) {
  if (!points.length) return '';
  return points.slice(1).reduce((path, point, index) => {
    const previous = points[index], mid = (previous.x + point.x) / 2;
    return `${path} C ${mid},${previous.y} ${mid},${point.y} ${point.x},${point.y}`;
  }, `M ${points[0].x},${points[0].y}`);
}

function Sparkline({ values, color, label }) {
  const min = Math.min(0, ...values), max = Math.max(...values, 1), range = max - min || 1;
  const plotted = values.length === 1 ? [values[0], values[0]] : values;
  const points = plotted.map((value, index) => ({ x: 2 + index / (plotted.length - 1) * 92, y: 32 - (value - min) / range * 27 }));
  return <svg className="cc-sparkline" viewBox="0 0 96 36" role="img" aria-label={label}><title>{label}</title><path d={curve(points)} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" /></svg>;
}

function Kpi({ title, value, badge, color, tone, values, caption, onClick }) {
  return <button className="cc-kpi" onClick={onClick} aria-label={`${title}: ${value}. ${caption}`}>
    <span className="cc-kpi-top"><span>{title}</span><span className={`cc-badge cc-badge-${tone}`}>{badge}</span></span>
    <span className="cc-kpi-main"><strong>{value}</strong><Sparkline values={values} color={color} label={caption} /></span>
  </button>;
}

function PanelMenu({ label, items }) {
  const [open, setOpen] = useState(false);
  return <div className="cc-menu" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
    <button className="cc-icon-button cc-menu-trigger" aria-label={`${label} options`} aria-expanded={open} onClick={() => setOpen(!open)}><MoreVertical size={18} /></button>
    {open && <div className="cc-menu-list" aria-label={`${label} actions`}>{items.map(item => <button key={item.label} onClick={() => { setOpen(false); item.action(); }}>{item.icon || <ArrowRight size={14} />}{item.label}</button>)}</div>}
  </div>;
}

function RevenuePanel({ snapshots, navigate }) {
  const [mode, setMode] = useState('accrual'), [windowMode, setWindowMode] = useState('all'), [hover, setHover] = useState(null), [visible, setVisible] = useState({ revenue: true, expenses: true });
  const id = useId().replaceAll(':', '');
  const points = windowMode === 'recent' ? snapshots.slice(-5) : snapshots;
  const firstName = mode === 'accrual' ? 'Revenue' : 'Collected';
  const firstKey = mode === 'accrual' ? 'earned' : 'collected';
  const maxValue = Math.max(...points.flatMap(point => [point.summary[firstKey], point.summary.actualCost]), 1000000);
  const ceiling = Math.ceil(maxValue / 1000000) * 1000000;
  const x = i => points.length === 1 ? 475 : 64 + i / (points.length - 1) * 820;
  const y = value => 273 - value / ceiling * 246;
  const rev = points.map((point, index) => ({ x: x(index), y: y(point.summary[firstKey]) }));
  const exp = points.map((point, index) => ({ x: x(index), y: y(point.summary.actualCost) }));
  const selected = hover == null ? null : points[Math.min(hover, points.length - 1)];
  const selectedIndex = Math.min(hover ?? points.length - 1, points.length - 1);
  const toggleLine = key => setVisible(old => old[key] && !old[key === 'revenue' ? 'expenses' : 'revenue'] ? old : { ...old, [key]: !old[key] });
  return <section className="cc-panel cc-revenue" aria-labelledby="cc-revenue-title">
    <div className="cc-panel-head"><h2 id="cc-revenue-title">Revenue vs. Expenses</h2><div className="cc-chart-controls">
      <button className={`cc-legend-toggle ${visible.revenue ? '' : 'cc-dimmed'}`} aria-pressed={visible.revenue} onClick={() => toggleLine('revenue')}><i style={{ background: COLORS.revenue }} />{firstName}</button>
      <button className={`cc-legend-toggle ${visible.expenses ? '' : 'cc-dimmed'}`} aria-pressed={visible.expenses} onClick={() => toggleLine('expenses')}><i style={{ background: COLORS.expenses }} />Expenses</button>
      <label className="cc-select"><span className="cc-sr-only">Chart accounting view</span><select value={mode} onChange={event => { setMode(event.target.value); setHover(null); }}><option value="accrual">Accrual</option><option value="receipts">Cash receipts</option></select><ChevronDown size={12} /></label>
      <label className="cc-select"><span className="cc-sr-only">Workflow history range</span><select value={windowMode} onChange={event => { setWindowMode(event.target.value); setHover(null); }}><option value="all">All stages</option><option value="recent">Last 5 stages</option></select><ChevronDown size={12} /></label>
    </div></div>
    <div className="cc-main-chart">
      <svg viewBox="0 0 910 320" role="group" aria-label={`${firstName} and job expenses by recorded workflow stage, in USD`}>
        <defs><linearGradient id={`${id}-revenue`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={COLORS.revenue} stopOpacity=".34" /><stop offset="1" stopColor={COLORS.revenue} stopOpacity="0" /></linearGradient><linearGradient id={`${id}-expenses`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={COLORS.expenses} stopOpacity=".25" /><stop offset="1" stopColor={COLORS.expenses} stopOpacity="0" /></linearGradient></defs>
        {[0, 1, 2, 3, 4].map(step => <g key={step}><line x1="48" x2="898" y1={y(step * ceiling / 4)} y2={y(step * ceiling / 4)} className="cc-gridline" /><text x="34" y={y(step * ceiling / 4) + 4} textAnchor="end" className="cc-axis">{shortUsd(step * ceiling / 4)}</text></g>)}
        {visible.expenses && <><path d={`${curve(exp)} L ${exp.at(-1).x},273 L ${exp[0].x},273 Z`} fill={`url(#${id}-expenses)`} /><path d={curve(exp)} fill="none" stroke={COLORS.expenses} strokeWidth="3.3" strokeLinecap="round" /></>}
        {visible.revenue && <><path d={`${curve(rev)} L ${rev.at(-1).x},273 L ${rev[0].x},273 Z`} fill={`url(#${id}-revenue)`} /><path d={curve(rev)} fill="none" stroke={COLORS.revenue} strokeWidth="3.3" strokeLinecap="round" /></>}
        <line x1={x(selectedIndex)} x2={x(selectedIndex)} y1="26" y2="273" className="cc-guide" />
        {points.map((point, index) => <g key={`${point.label}-${index}`} className="cc-chart-point" tabIndex="0" role="button" aria-label={`${point.label}: ${firstName} ${usd(point.summary[firstKey])}, expenses ${usd(point.summary.actualCost)}`} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)} onClick={() => setHover(index)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setHover(index); } if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); const sibling = event.key === 'ArrowRight' ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling; if (sibling?.classList.contains('cc-chart-point')) sibling.focus(); } }}>
          <rect x={x(index) - 23} y="18" width="46" height="266" fill="transparent" />
          {visible.revenue && <circle cx={x(index)} cy={rev[index].y} r={selectedIndex === index ? 6 : 3.5} fill={COLORS.revenue} stroke="#10192b" strokeWidth="2" />}
          {visible.expenses && <circle cx={x(index)} cy={exp[index].y} r={selectedIndex === index ? 6 : 3.5} fill={COLORS.expenses} stroke="#10192b" strokeWidth="2" />}
          <text x={x(index)} y="306" textAnchor="middle" className="cc-axis cc-stage-label">{point.label}</text>
        </g>)}
      </svg>
      {selected && <div className="cc-chart-tooltip" role="status"><b>{selected.label}</b><span><i style={{ background: COLORS.revenue }} />{firstName}<strong>{usd(selected.summary[firstKey])}</strong></span><span><i style={{ background: COLORS.expenses }} />Expenses<strong>{usd(selected.summary.actualCost)}</strong></span></div>}
    </div>
    <div className="cc-chart-caption"><span>Recorded workflow stages · Parker residence · USD</span><button onClick={() => navigate('Ledger')}>View ledger <ArrowRight size={12} /></button></div>
  </section>;
}

function CostPanel({ ledger, summary, navigate, onExport, onOpenJobTab }) {
  const [basis, setBasis] = useState('budget'), [active, setActive] = useState(null);
  const categories = [['materials', 'Materials', COLORS.revenue], ['labor', 'Labor & burden', COLORS.green], ['subcontract', 'Subcontractors', COLORS.purple]];
  const rows = categories.map(([key, label, color]) => ({ key, label, color, amount: basis === 'budget' ? ledger.job.budget[key] : ledger.journal.flatMap(entry => entry.lines).filter(line => line.account === key).reduce((sum, line) => sum + line.debit - line.credit, 0) }));
  const total = rows.reduce((sum, row) => sum + row.amount, 0), radius = 66, circumference = 2 * Math.PI * radius;
  let accumulated = 0;
  return <section className="cc-panel cc-cost" aria-labelledby="cc-cost-title">
    <div className="cc-panel-head"><h2 id="cc-cost-title">Job Cost Centers</h2><PanelMenu label="Job cost centers" items={[{ label: basis === 'budget' ? 'Show posted actuals' : 'Show original budget', action: () => { setBasis(basis === 'budget' ? 'actual' : 'budget'); setActive(null); } }, { label: 'Open job costs', action: () => onOpenJobTab ? onOpenJobTab('Costs') : navigate('Job workspace') }, { label: 'Export evidence', action: onExport, icon: <Download size={14} /> }]} /></div>
    <div className="cc-cost-body"><div className="cc-donut-wrap"><svg className="cc-donut" viewBox="0 0 200 200" role="img" aria-label={`${basis === 'budget' ? 'Original budget' : 'Posted costs'}: ${rows.map(row => `${row.label} ${usd(row.amount)}`).join(', ')}`}>
      <circle cx="100" cy="100" r={radius} fill="none" stroke="#1C2941" strokeWidth="28" />
      {rows.map((row, index) => { const length = total ? row.amount / total * circumference : 0; const offset = accumulated; accumulated += length; return <circle key={row.key} cx="100" cy="100" r={radius} fill="none" stroke={row.color} strokeWidth={active === index ? '31' : '28'} strokeDasharray={`${Math.max(0, length - 4)} ${circumference - Math.max(0, length - 4)}`} strokeDashoffset={-offset} transform="rotate(-90 100 100)" className={active != null && active !== index ? 'cc-donut-muted' : ''} />; })}
      <circle cx="100" cy="100" r="46" fill="none" stroke="#173D4D" strokeWidth="1.5" />
      {active != null && <><text x="100" y="99" textAnchor="middle" className="cc-donut-value">{shortUsd(rows[active].amount)}</text><text x="100" y="115" textAnchor="middle" className="cc-donut-label">{total ? Math.round(rows[active].amount / total * 100) : 0}% of total</text></>}
    </svg></div>
    <div className="cc-cost-legend">{rows.map((row, index) => <button key={row.key} className={active === index ? 'cc-cost-active' : ''} onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(index)} onBlur={() => setActive(null)} onClick={() => setActive(active === index ? null : index)} aria-label={`${row.label}: ${usd(row.amount)}, ${total ? Math.round(row.amount / total * 100) : 0}%`}><i style={{ background: row.color }} /><span>{row.label}</span><b>{total ? Math.round(row.amount / total * 100) : 0}%</b></button>)}</div></div>
    <div className="cc-cost-foot"><button onClick={() => { setBasis(basis === 'budget' ? 'actual' : 'budget'); setActive(null); }}>{basis === 'budget' ? 'Original budget' : 'Posted actuals'} <ChevronDown size={12} /></button><strong>{usd(basis === 'budget' ? summary.originalBudget : total)}</strong></div>
  </section>;
}

function TransactionPanel({ ledger, navigate, onEntry, onAction, next, onExport }) {
  const [filter, setFilter] = useState('latest');
  const entries = [...ledger.journal].reverse().filter(entry => filter === 'cash' ? entry.lines.some(line => line.account === 'cash') : filter === 'costs' ? entry.lines.some(line => ['materials', 'subcontract', 'labor'].includes(line.account)) : true).slice(0, 4);
  return <section className="cc-panel cc-transactions" aria-labelledby="cc-transactions-title">
    <div className="cc-panel-head"><h2 id="cc-transactions-title">Real-Time Transaction Feed</h2><div className="cc-feed-actions"><label className="cc-select"><span className="cc-sr-only">Filter transaction feed</span><select value={filter} onChange={event => setFilter(event.target.value)}><option value="latest">Latest entries</option><option value="cash">Cash receipts</option><option value="costs">Job costs</option></select><ChevronDown size={12} /></label><PanelMenu label="Transaction feed" items={[{ label: 'Open general ledger', action: () => navigate('Ledger') }, { label: 'Export evidence', action: onExport, icon: <Download size={14} /> }]} /></div></div>
    <div className="cc-feed-scroll"><table className="cc-feed-table"><thead><tr><th>Date</th><th>Description</th><th>Cost center</th><th className="cc-numeric">Amount</th><th>Status</th></tr></thead><tbody>{entries.map((entry, index) => {
      const cost = entry.lines.find(line => ['materials', 'subcontract', 'labor'].includes(line.account)), cash = entry.lines.find(line => line.account === 'cash');
      const amount = cost ? -cost.debit + cost.credit : cash ? cash.debit - cash.credit : entry.lines.reduce((sum, line) => sum + line.debit, 0);
      const center = cost ? { materials: 'Materials', subcontract: 'Subcontract', labor: 'Labor' }[cost.account] : 'Operations';
      return <tr key={entry.id} className={index === 0 ? 'cc-feed-first' : ''}><td>{entry.accountingDate.slice(5, 7)}/{entry.accountingDate.slice(8)}/{entry.accountingDate.slice(0, 4)}</td><td><button onClick={() => onEntry(entry)}>{entry.description}</button></td><td>{center}</td><td className={`cc-numeric ${amount < 0 ? 'cc-negative' : 'cc-positive'}`}>{amount < 0 ? '−' : ''}{usd(Math.abs(amount), true)}</td><td><span className="cc-badge cc-badge-green">Posted</span></td></tr>;
    })}</tbody></table>{!entries.length && <div className="cc-empty"><p>No {filter === 'latest' ? 'posted entries' : filter === 'cash' ? 'cash receipts' : 'job costs'} yet.</p><button onClick={next ? onAction : () => navigate('Ledger')}>{next ? 'Review next accounting action' : 'Open ledger'}<ArrowRight size={14} /></button></div>}</div>
    <div className="cc-feed-foot"><span>{ledger.journal.length} posted entries · Local sample ledger</span><button onClick={() => navigate('Ledger')}>View all <ArrowRight size={12} /></button></div>
  </section>;
}

export function ForecastPanel({ summary, ledger, commands, navigate, expanded = false }) {
  const [collection, setCollection] = useState(100), [showAssumptions, setShowAssumptions] = useState(false);
  const snapshots = useMemo(() => snapshotsFrom(commands, ledger), [commands, ledger]);
  const id = useId().replaceAll(':', '');
  const remainingReceipts = summary.billed > 0 ? Math.max(0, summary.ar - Math.min(summary.deposits, summary.ar)) : Math.max(0, summary.revisedContract - summary.collected);
  const costsToSettle = summary.ap + summary.payroll + summary.remainingForecast;
  const receipts = Math.round(remainingReceipts * collection / 100), projected = summary.cash + receipts - costsToSettle;
  const historic = snapshots.map(point => point.summary.cash);
  const actual = historic.length === 1 ? [historic[0], historic[0]] : historic;
  const values = [...actual, summary.cash + receipts, projected];
  const top = Math.max(...values, 1000000), bottom = Math.min(...values, 0), range = top - bottom || 1;
  const width = 306, left = 43, right = 293, upper = 15, lower = 145;
  const coords = values.map((value, index) => ({ x: left + index / (values.length - 1) * (right - left), y: lower - (value - bottom) / range * (lower - upper) }));
  const actualCoords = coords.slice(0, actual.length), forecastCoords = coords.slice(actual.length - 1);
  return <section className={`cc-panel cc-forecast ${expanded ? 'cc-forecast-expanded' : ''}`} aria-labelledby={`${id}-forecast-title`}>
    <div className="cc-panel-head"><h2 id={`${id}-forecast-title`}>Cash Forecast &amp; Insights</h2><PanelMenu label="Cash forecast" items={[{ label: collection === 100 ? 'Scenario: collect 50%' : 'Scenario: collect 100%', action: () => setCollection(collection === 100 ? 50 : 100) }, { label: showAssumptions ? 'Hide assumptions' : 'View assumptions', action: () => setShowAssumptions(!showAssumptions) }, { label: 'Open receivables', action: () => navigate('Invoices'), icon: <ExternalLink size={14} /> }]} /></div>
    <div className="cc-forecast-sub"><span>Cash settlement scenario</span><span><i />{collection}% collected</span></div>
    <svg className="cc-forecast-chart" viewBox={`0 0 ${width} 176`} role="img" aria-label={`Deterministic cash scenario. Current cash ${usd(summary.cash)}; projected receipts ${usd(receipts)}; outstanding and remaining forecast costs ${usd(costsToSettle)}; cash after settlement ${usd(projected)}. This is not a prediction.`}>
      <defs><linearGradient id={`${id}-forecast-fill`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={COLORS.revenue} stopOpacity=".25" /><stop offset="1" stopColor={COLORS.revenue} stopOpacity="0" /></linearGradient></defs>
      {[0, 1, 2, 3, 4].map(step => <g key={step}><line x1={left - 4} x2={right + 4} y1={upper + step * (lower - upper) / 4} y2={upper + step * (lower - upper) / 4} className="cc-gridline" /><text x={left - 11} y={upper + step * (lower - upper) / 4 + 3} textAnchor="end" className="cc-forecast-axis">{shortUsd(top - step * range / 4)}</text></g>)}
      <path d={`${curve(coords)} L ${right},${lower} L ${left},${lower} Z`} fill={`url(#${id}-forecast-fill)`} />
      {actualCoords.map((point, index) => <rect key={index} x={point.x - 3.5} y={point.y} width="7" height={Math.max(0, lower - point.y)} rx="1" fill="#215A69" opacity=".55" />)}
      <path d={curve(actualCoords)} fill="none" stroke={COLORS.revenue} strokeWidth="2.2" strokeLinecap="round" />
      <path d={curve(forecastCoords)} fill="none" stroke="#62D9DC" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="3 5" />
      <circle cx={coords.at(-1).x} cy={coords.at(-1).y} r="3" fill="#62D9DC" />
      <text x={left} y="166" className="cc-forecast-axis">Recorded</text><text x={actualCoords.at(-1).x} y="166" textAnchor="middle" className="cc-forecast-axis">Now</text><text x={right} y="166" textAnchor="end" className="cc-forecast-axis">Settled</text>
    </svg>
    <div className="cc-insight"><Sparkles size={15} /><p>{shortUsd(receipts)} in {summary.billed > 0 ? 'net receivables' : 'remaining contract receipts'} less {shortUsd(costsToSettle)} in costs leaves <strong>{usd(projected)}</strong> after settlement.</p></div>
    {showAssumptions && <div className="cc-assumptions"><b>Scenario assumptions</b><p>Collect {collection}% of {usd(remainingReceipts)} {summary.billed > 0 ? 'net receivables after deposits are applied' : 'uncollected contract value after accepted completion'}; settle {usd(summary.ap + summary.payroll)} in existing AP and payroll plus {usd(summary.remainingForecast)} in forecast costs. No timing, tax, overhead, financing, or AI prediction is assumed.</p></div>}
    {expanded && <div className="cc-scenario-detail"><div className="cc-scenario-metrics"><div><span>Current cash</span><strong>{usd(summary.cash)}</strong></div><div><span>Scenario receipts</span><strong>{usd(receipts)}</strong></div><div><span>Costs to settle</span><strong>{usd(costsToSettle)}</strong></div><div><span>Cash after settlement</span><strong>{usd(projected)}</strong></div></div><label className="cc-scenario-slider">Collection scenario <strong>{collection}%</strong><input type="range" min="0" max="100" step="10" value={collection} onChange={event => setCollection(Number(event.target.value))} aria-label="Percentage of remaining receipts collected" /></label><p className="cc-scenario-note">This calculation uses the sample contract, receivables, deposits, and job cost forecast. It models settlement amounts; it does not estimate when customers will pay.</p></div>}
  </section>;
}

function ClosePanel({ checks, navigate, onExport }) {
  const passed = checks.filter(([, done]) => done).length, percent = Math.round(passed / checks.length * 100), circumference = 2 * Math.PI * 63;
  return <section className="cc-panel cc-close" aria-labelledby="cc-close-title"><div className="cc-panel-head"><h2 id="cc-close-title">Compliance &amp; Close</h2><PanelMenu label="Compliance and close" items={[{ label: 'View close checklist', action: () => navigate('Close') }, { label: 'Export close evidence', action: onExport, icon: <Download size={14} /> }]} /></div>
    <button className="cc-close-visual" onClick={() => navigate('Close')} aria-label={`Close readiness ${percent}%. ${passed} of ${checks.length} checks complete. Open close checklist.`}><svg viewBox="0 0 190 190" aria-hidden="true"><circle cx="95" cy="95" r="63" fill="none" stroke="#1B2941" strokeWidth="12" /><circle cx="95" cy="95" r="63" fill="none" stroke={COLORS.green} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${passed / checks.length * circumference} ${circumference}`} transform="rotate(-90 95 95)" /></svg><span><strong>{percent}%</strong><small>Close readiness</small></span></button>
    <div className="cc-close-foot"><span>Checks verified</span><strong>{passed} / {checks.length}</strong></div>
  </section>;
}

export default function CommandDashboard({ ledger, commands, summary, next, fixtures, navigate, onAction, onEntry, onNewJob, onExport, onOpenJobTab }) {
  const [showHistory, setShowHistory] = useState(false);
  const snapshots = useMemo(() => snapshotsFrom(commands, ledger), [commands, ledger]);
  const checks = closeChecks(ledger, summary), remaining = remainingActions(ledger, summary), passing = fixtures.filter(fixture => fixture.passed).length;
  const fixturePercent = fixtures.length ? passing / fixtures.length * 100 : 0;
  return <div className="cc-dashboard">
    <div className="cc-heading"><div><div className="eyebrow">YOUR BUSINESS, AT A GLANCE</div><h1>Dashboard</h1><p className="roofus-dashboard-subtitle">Every roof. Every number. One clear view.</p></div><div className="cc-heading-actions"><button className={`cc-icon-button cc-history-button ${showHistory ? 'cc-is-active' : ''}`} aria-label="Show recorded workflow history" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}><Clock3 size={18} /></button><label className="cc-select cc-view-select"><span className="cc-sr-only">Workspace view</span><select value="Overview" onChange={event => event.target.value === 'Job workspace' && onOpenJobTab ? onOpenJobTab('Overview') : navigate(event.target.value)}><option value="Overview">Dashboard</option><option value="Job workspace">Job workspace</option><option value="Ledger">Ledger</option><option value="Forecasting">Forecasting</option><option value="Close">Close checklist</option></select><ChevronDown size={14} /></label></div></div>
    {showHistory && <section className="cc-history" aria-label="Recorded workflow history"><div><h2>Recorded workflow</h2><span>{commands.length} completed actions · {ledger.businessDate}</span></div><ol>{snapshots.map((point, index) => <li key={index}><Check size={12} /><span>{point.label}</span></li>)}</ol></section>}
    <section className="cc-kpis" aria-label="Key financial metrics">
      <Kpi title="Recognized Revenue" value={shortUsd(summary.earned)} badge="Accrual" tone="green" color={COLORS.green} values={snapshots.map(point => point.summary.earned)} caption="Recognized revenue by recorded workflow stage" onClick={() => navigate('Reports')} />
      <Kpi title="Forecast Gross Margin" value={summary.margin == null ? '—' : `${summary.margin.toFixed(1)}%`} badge="Forecast" tone="green" color={COLORS.expenses} values={snapshots.map(point => point.summary.margin || 0)} caption="Forecast gross margin by recorded workflow stage" onClick={() => onOpenJobTab ? onOpenJobTab('Overview') : navigate('Job workspace')} />
      <Kpi title="Pending Workflow Actions" value={String(remaining)} badge={remaining ? 'To review' : 'Complete'} tone={remaining ? 'red' : 'green'} color={COLORS.red} values={snapshots.map(point => remainingActions(point.state, point.summary))} caption="Remaining actions by recorded workflow stage" onClick={next ? onAction : () => navigate('Close')} />
      <Kpi title="Accounting Controls" value={`${Math.round(fixturePercent)}%`} badge={`${passing} / ${fixtures.length}`} tone="cyan" color={COLORS.revenue} values={fixtures.map((fixture, index) => fixtures.slice(0, index + 1).filter(item => item.passed).length / (index + 1) * 100)} caption={`${passing} of ${fixtures.length} executable fixtures pass. Sparkline shows cumulative fixture pass rate.`} onClick={() => navigate('Reports')} />
    </section>
    <div className="cc-upper-grid"><RevenuePanel snapshots={snapshots} navigate={navigate} /><CostPanel ledger={ledger} summary={summary} navigate={navigate} onExport={onExport} onOpenJobTab={onOpenJobTab} /></div>
    <div className="cc-lower-grid"><TransactionPanel ledger={ledger} navigate={navigate} onEntry={onEntry} onAction={onAction} next={next} onExport={onExport} /><ForecastPanel summary={summary} ledger={ledger} commands={commands} navigate={navigate} /><ClosePanel checks={checks} navigate={navigate} onExport={onExport} /></div>
    <div className="cc-next-action"><span><i />{next ? <>Next up: <strong>{next.label}</strong></> : <>All workflow actions complete. <strong>Ready for close review.</strong></>}</span><div><button onClick={onNewJob}><Plus size={14} />New job</button><button className="cc-next-primary" onClick={next ? onAction : () => navigate('Close')}>{next ? 'Review action' : 'Review close'}<ArrowRight size={14} /></button></div></div>
  </div>;
}
