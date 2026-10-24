/**
 * Roofline deterministic accounting demonstrator, policy roof-us-completion-v1.
 * USD amounts are integer cents. FX uses exact rational rates and half-away-from-zero
 * rounding. All mutations happen on an isolated copy that is published only on success.
 * These browser-side scope checks demonstrate command rules, NOT production identity,
 * persistence isolation, ACID storage, concurrency locks, or payment/provider integration.
 */

export const POLICY_VERSION = 'roof-us-completion-v1';
export const ACCOUNTS = Object.freeze({
  cash: { code: '1000', name: 'Operating cash', normal: 'debit' },
  ar: { code: '1100', name: 'Accounts receivable', normal: 'debit' },
  retainage: { code: '1110', name: 'Retainage receivable', normal: 'debit' },
  inventory: { code: '1150', name: 'Inventory', normal: 'debit' },
  dueFrom: { code: '1200', name: 'Intercompany receivable', normal: 'debit' },
  ap: { code: '2000', name: 'Accounts payable', normal: 'credit' },
  deposits: { code: '2100', name: 'Customer deposits', normal: 'credit' },
  customerCredits: { code: '2110', name: 'Customer credits', normal: 'credit' },
  payroll: { code: '2200', name: 'Payroll clearing', normal: 'credit' },
  grni: { code: '2300', name: 'Goods received, not invoiced', normal: 'credit' },
  dueTo: { code: '2400', name: 'Intercompany payable', normal: 'credit' },
  revenue: { code: '4000', name: 'Roofing revenue', normal: 'credit' },
  fxGain: { code: '4900', name: 'Realized foreign exchange gain', normal: 'credit' },
  materials: { code: '5000', name: 'Job materials', normal: 'debit' },
  subcontract: { code: '5100', name: 'Job subcontractors', normal: 'debit' },
  labor: { code: '5200', name: 'Job labor and burden', normal: 'debit' },
  fxLoss: { code: '5300', name: 'Realized foreign exchange loss', normal: 'debit' },
});

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}
function integer(value, name = 'Amount', { positive = false } = {}) {
  if (!Number.isSafeInteger(value) || (positive && value <= 0)) {
    fail('INVALID_AMOUNT', `${name} must be ${positive ? 'a positive' : 'a safe'} integer number of cents.`);
  }
  return value;
}
function add(a, b) { return integer(a + b, 'Calculated amount'); }
function sum(values) { return values.reduce(add, 0); }
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function isoDate(value) {
  const parsed = typeof value === 'string' ? new Date(`${value}T00:00:00Z`) : null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail('INVALID_DATE', 'Use an actual calendar date in YYYY-MM-DD format.');
  }
  return value;
}
export function roundRatio(cents, numerator, denominator) {
  integer(cents); integer(numerator, 'Rate numerator'); integer(denominator, 'Rate denominator');
  if (denominator <= 0 || numerator < 0) fail('INVALID_RATE', 'An FX rate needs a nonnegative numerator and positive denominator.');
  const product = BigInt(cents) * BigInt(numerator);
  const sign = product < 0n ? -1n : 1n;
  const absolute = product * sign;
  const divisor = BigInt(denominator);
  const result = sign * (absolute / divisor + (2n * (absolute % divisor) >= divisor ? 1n : 0n));
  return integer(Number(result), 'Converted amount');
}

export function createDemoState() {
  return freeze({
    schemaVersion: 1, policyVersion: POLICY_VERSION, currency: 'USD', precision: 2,
    tenantId: 'tenant-ridgeline', entityId: 'entity-us', branchId: 'branch-chicago-north',
    actorId: 'user-controller', revision: 0, businessDate: '2026-10-15',
    actors: [
      { id: 'user-controller', name: 'Sean Harris', tenantId: 'tenant-ridgeline', entityIds: ['entity-us'], branchIds: ['branch-chicago-north'], jobIds: ['RF-2026-041'], permissions: ['*'] },
      { id: 'user-auditor', name: 'Read-only auditor', tenantId: 'tenant-ridgeline', entityIds: ['entity-us'], branchIds: ['branch-chicago-north'], jobIds: ['RF-2026-041'], permissions: ['read'] },
      { id: 'user-foreman', name: 'Crew foreman', tenantId: 'tenant-ridgeline', entityIds: ['entity-us'], branchIds: ['branch-chicago-north'], jobIds: ['RF-2026-041'], permissions: ['field.submit'] },
    ],
    job: {
      id: 'RF-2026-041', name: 'Parker residence', customer: 'Jamie Parker',
      address: '1842 Maple Avenue, Evanston, IL', branch: 'Chicago North', entity: 'Ridgeline Roofing',
      roofingType: 'Residential replacement', roofSquares: 30, squareFeetPerSquare: 100,
      originalContract: 3000000, approvedChanges: [], pendingChanges: 0,
      budget: { materials: 800000, subcontract: 400000, labor: 500000 },
      originalBudget: 1700000, contractStatus: 'signed', recognitionPolicy: 'accepted-completion',
    },
    periods: { '2026-09': 'open', '2026-10': 'open' },
    documents: [{ id: 'contract-041', type: 'contract', status: 'signed', amount: 3000000, jobId: 'RF-2026-041', tenantId: 'tenant-ridgeline', entityId: 'entity-us', documentDate: '2026-10-01', evidence: 'Synthetic signed residential replacement contract' }],
    journal: [], outbox: [], audit: [], idempotency: {}, reconciliation: null,
  });
}

function line(account, debit = 0, credit = 0) {
  if (!ACCOUNTS[account]) fail('UNKNOWN_ACCOUNT', `Unknown account: ${account}`);
  integer(debit); integer(credit);
  if (debit < 0 || credit < 0 || (debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
    fail('INVALID_LINE', 'A line must have one positive debit or credit.');
  }
  return { account, code: ACCOUNTS[account].code, name: ACCOUNTS[account].name, debit, credit };
}
function entryTotals(lines) {
  if (!Array.isArray(lines) || lines.length < 2) fail('UNBALANCED_ENTRY', 'A journal entry requires at least two lines.');
  const debit = sum(lines.map(l => integer(l.debit)));
  const credit = sum(lines.map(l => integer(l.credit)));
  if (debit !== credit) fail('UNBALANCED_ENTRY', `Debits ${debit} do not equal credits ${credit}.`);
  return { debit, credit };
}
function balance(state, account, cutoff) {
  return sum(state.journal.filter(e => !cutoff || e.accountingDate <= cutoff).flatMap(e => e.lines.filter(l => l.account === account).map(l => add(l.debit, -l.credit))));
}
function hasActiveDocument(state, type) {
  return state.documents.some(d => d.type === type && !state.journal.some(e => e.reversalOf && e.reversalOf === d.journalEntryId));
}
function validateScope(state, command) {
  if (command.actor !== undefined) fail('ACCESS_DENIED', 'Select a known actor ID; caller-provided permission objects are not accepted.');
  const actor = state.actors.find(a => a.id === (command.actorId ?? state.actorId));
  const tenantId = command.tenantId ?? state.tenantId;
  const entityId = command.entityId ?? state.entityId;
  const branchId = command.branchId ?? state.branchId;
  const jobId = command.jobId ?? state.job.id;
  if (!actor || tenantId !== state.tenantId || entityId !== state.entityId || branchId !== state.branchId || jobId !== state.job.id || actor.tenantId !== tenantId || !actor.entityIds.includes(entityId) || !actor.branchIds.includes(branchId) || !actor.jobIds.includes(jobId)) {
    fail('ACCESS_DENIED', 'Actor, tenant, entity, branch, and job must share an authorized scope.');
  }
  if (!actor.permissions.includes('*') && !actor.permissions.includes(command.type)) fail('ACCESS_DENIED', 'This actor cannot execute that financial command.');
  return actor;
}
function post(state, document, lines, command, extra = {}) {
  if (state.periods[command.accountingDate.slice(0, 7)] !== 'open') fail('PERIOD_LOCKED', 'The accounting period is closed or has not been opened.');
  entryTotals(lines);
  const entry = {
    id: `je-${String(state.journal.length + 1).padStart(6, '0')}`,
    sourceDocumentId: document.id, tenantId: state.tenantId, entityId: state.entityId,
    branchId: state.branchId, jobId: state.job.id, currency: state.currency,
    description: document.description, accountingDate: command.accountingDate,
    documentDate: command.documentDate, servicePeriod: command.servicePeriod,
    postedAt: command.timestamp, postedBy: command.actorId, policyVersion: state.policyVersion,
    transactionId: document.transactionId, lines, ...extra,
  };
  document.journalEntryId = entry.id;
  state.journal.push(entry);
  if (lines.some(l => l.account === 'cash') && state.reconciliation) state.reconciliation = { ...state.reconciliation, status: 'stale' };
  return entry;
}

const AMOUNTS = { deposit: 1000000, materials: 800000, subcontract: 400000, labor: 500000, approveChange: 200000, completeInvoice: 3200000, applyDeposit: 1000000, collect: 2200000, reconcile: 3200000 };
const LABELS = {
  deposit: 'Receive customer deposit', materials: 'Post approved materials bill',
  subcontract: 'Approve subcontract work', labor: 'Post burdened labor',
  approveChange: 'Approve contract change', completeInvoice: 'Accept completion & invoice',
  applyDeposit: 'Apply customer deposit', collect: 'Receive final payment', reconcile: 'Reconcile bank statement',
};
const DESCRIPTIONS = {
  deposit: 'Receive $10,000 into cash and hold it as a customer deposit liability.',
  materials: 'Post $8,000 of installed materials to the job and accounts payable.',
  subcontract: 'Approve $4,000 of completed subcontract work; the amount remains payable.',
  labor: 'Record $5,000 of fully burdened labor against payroll clearing.',
  approveChange: 'Approve the $2,000 decking change. Contract value changes; revenue does not.',
  completeInvoice: 'Record accepted completion evidence, recognize $32,000, and issue the final invoice.',
  applyDeposit: 'Apply the existing $10,000 deposit to receivables without recording more cash.',
  collect: 'Collect the remaining $22,000 receivable.',
  reconcile: 'Match both existing receipts to the synthetic $32,000 statement; no new cash posting.',
};

export function getNextAction(state) {
  const type = Object.keys(AMOUNTS).find(t => t === 'reconcile' ? !summarize(state).reconciled : !hasActiveDocument(state, t));
  if (!type) return null;
  const metrics = summarize(state);
  const amount = type === 'completeInvoice' ? metrics.revisedContract : type === 'applyDeposit' ? Math.min(metrics.deposits, metrics.ar) : type === 'collect' ? metrics.ar : type === 'reconcile' ? metrics.cash : AMOUNTS[type];
  return {
    type, label: LABELS[type], description: DESCRIPTIONS[type], amount,
    idempotencyKey: `demo:${type}:${state.revision}`, actorId: state.actorId,
    expectedRevision: state.revision, approved: true, accepted: type === 'completeInvoice',
    acceptanceEvidence: type === 'completeInvoice' ? 'Synthetic signed completion certificate: COMP-041' : undefined,
  };
}

/** Returns a frozen NEW state. If an exception is thrown the input is unchanged. */
export function executeCommand(state, input) {
  if (!input || typeof input !== 'object') fail('INVALID_COMMAND', 'A command object is required.');
  const actor = validateScope(state, input);
  if (typeof input.idempotencyKey !== 'string' || !input.idempotencyKey.trim() || input.idempotencyKey.length > 160 || ['__proto__', 'constructor', 'prototype'].includes(input.idempotencyKey)) fail('IDEMPOTENCY_REQUIRED', 'A stable idempotency key is required.');
  const raw = { ...input };
  delete raw.label; delete raw.description; delete raw.expectedRevision;
  const fingerprint = stable(raw);
  const recorded = Object.prototype.hasOwnProperty.call(state.idempotency, input.idempotencyKey) ? state.idempotency[input.idempotencyKey] : null;
  if (recorded) {
    if (recorded.fingerprint !== fingerprint) fail('IDEMPOTENCY_CONFLICT', 'The idempotency key was already used with a different payload.');
    return freeze(copy(state));
  }
  if (input.expectedRevision !== undefined && input.expectedRevision !== state.revision) fail('REVISION_CONFLICT', 'The workspace changed. Refresh before retrying this command with a new key.');
  const known = [...Object.keys(AMOUNTS), 'reverse', 'lockPeriod'];
  if (!known.includes(input.type)) fail('UNKNOWN_COMMAND', `Unsupported command: ${input.type}`);
  const command = {
    ...input, actorId: actor.id,
    accountingDate: isoDate(input.accountingDate ?? state.businessDate),
    documentDate: isoDate(input.documentDate ?? state.businessDate),
    dueDate: isoDate(input.dueDate ?? '2026-11-14'),
    servicePeriod: input.servicePeriod ?? { start: '2026-10-01', end: '2026-10-15' },
    timestamp: new Date(Date.UTC(2026, 9, 15, 14, 0, state.revision)).toISOString(),
  };
  isoDate(command.servicePeriod.start); isoDate(command.servicePeriod.end);
  if (command.servicePeriod.start > command.servicePeriod.end) fail('INVALID_DATE', 'The service period ends before it starts.');
  if (command.type !== 'lockPeriod' && state.periods[command.accountingDate.slice(0, 7)] !== 'open') fail('PERIOD_LOCKED', 'The accounting period is closed or has not been opened.');
  const amount = input.amount ?? AMOUNTS[input.type];
  if (!['reverse', 'lockPeriod'].includes(command.type)) integer(amount, 'Amount', { positive: true });
  const next = copy(state);
  const transactionId = `tx-${String(state.revision + 1).padStart(6, '0')}`;
  const document = {
    id: `doc-${String(state.revision + 1).padStart(6, '0')}`, type: command.type,
    description: LABELS[command.type] ?? command.type, status: 'posted', amount: amount ?? 0,
    tenantId: state.tenantId, entityId: state.entityId, branchId: state.branchId, jobId: state.job.id,
    documentDate: command.documentDate, accountingDate: command.accountingDate,
    servicePeriod: command.servicePeriod, dueDate: command.dueDate, createdAt: command.timestamp,
    actorId: actor.id, transactionId, source: 'synthetic-demo',
    evidence: input.evidence ?? `Synthetic ${command.type} evidence for RF-2026-041`,
  };
  const metrics = summarize(state);
  const approved = () => { if (command.approved !== true) fail('APPROVAL_REQUIRED', 'Explicit approval is required before posting.'); document.approval = { actorId: actor.id, approvedAt: command.timestamp }; };
  switch (command.type) {
    case 'deposit':
      if (hasActiveDocument(state, 'completeInvoice')) fail('INVALID_STATE', 'After invoicing, record a payment against the receivable.');
      post(next, document, [line('cash', amount), line('deposits', 0, amount)], command);
      break;
    case 'materials':
    case 'subcontract':
      approved();
      document.vendor = command.vendor ?? (command.type === 'materials' ? 'Lone Star Roofing Supply' : 'Summit Roofing Crews');
      post(next, document, [line(command.type, amount), line('ap', 0, amount)], command);
      break;
    case 'labor':
      approved();
      document.payrollReference = command.payrollReference ?? 'SYNTHETIC-PAYROLL-041';
      post(next, document, [line('labor', amount), line('payroll', 0, amount)], command);
      break;
    case 'approveChange':
      approved();
      if (hasActiveDocument(state, 'completeInvoice')) fail('INVALID_STATE', 'The completed contract requires a separately reviewed post-completion change.');
      document.status = 'approved';
      next.job.approvedChanges.push({ id: document.id, amount, description: 'Replace damaged decking', approvedAt: command.timestamp, actorId: actor.id });
      break;
    case 'completeInvoice':
      approved();
      if (hasActiveDocument(state, 'completeInvoice')) fail('ALREADY_INVOICED', 'This completed contract already has an active final invoice.');
      if (command.accepted !== true || typeof command.acceptanceEvidence !== 'string' || !command.acceptanceEvidence.trim()) fail('ACCEPTANCE_REQUIRED', 'Accepted completion and evidence are required by this recognition policy.');
      if (amount !== metrics.revisedContract) fail('CONTRACT_MISMATCH', 'The final invoice must equal the approved revised contract.');
      document.acceptanceEvidence = command.acceptanceEvidence;
      document.recognitionPolicy = state.job.recognitionPolicy;
      post(next, document, [line('ar', amount), line('revenue', 0, amount)], command);
      break;
    case 'applyDeposit':
      if (amount > metrics.deposits || amount > metrics.ar) fail('ALLOCATION_EXCEEDED', 'The application exceeds available deposits or the open receivable.');
      document.invoiceId = state.documents.find(d => d.type === 'completeInvoice' && !state.journal.some(e => e.reversalOf === d.journalEntryId))?.id;
      post(next, document, [line('deposits', amount), line('ar', 0, amount)], command);
      break;
    case 'collect': {
      if (!hasActiveDocument(state, 'completeInvoice')) fail('INVALID_STATE', 'A posted invoice is required before applying a receipt.');
      const applied = Math.min(amount, metrics.ar);
      if (applied < 0) fail('CONTROL_ACCOUNT_NEGATIVE', 'Accounts receivable cannot be negative.');
      const overpayment = amount - applied;
      document.appliedAmount = applied; document.unappliedAmount = overpayment;
      document.payer = command.payer ?? 'Homeowner';
      document.invoiceId = state.documents.find(d => d.type === 'completeInvoice' && !state.journal.some(e => e.reversalOf === d.journalEntryId))?.id;
      const lines = [line('cash', amount)];
      if (applied) lines.push(line('ar', 0, applied));
      if (overpayment) lines.push(line('customerCredits', 0, overpayment));
      post(next, document, lines, command);
      break;
    }
    case 'reconcile': {
      const cashEntries = state.journal.filter(e => e.lines.some(l => l.account === 'cash') && e.accountingDate <= command.accountingDate);
      const ids = command.matchedEntryIds ?? cashEntries.map(e => e.id);
      if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !cashEntries.some(e => e.id === id)) || cashEntries.some(e => !ids.includes(e.id))) fail('RECONCILIATION_MATCH', 'Match each existing cash entry exactly once for this synthetic statement.');
      const bookBalance = balance(state, 'cash', command.accountingDate);
      if (amount !== bookBalance) fail('RECONCILIATION_DIFFERENCE', 'Statement closing balance must equal the matched book balance.');
      document.status = 'reconciled';
      next.reconciliation = { status: 'reconciled', statementId: command.statementId ?? 'SYNTHETIC-OCT-2026', openingBalance: 0, statementBalance: amount, bookBalance, difference: 0, matchedEntryIds: ids, accountingDate: command.accountingDate, documentId: document.id };
      break;
    }
    case 'reverse': {
      if (typeof command.reason !== 'string' || command.reason.trim().length < 3) fail('REASON_REQUIRED', 'Provide a reversal reason.');
      const original = state.journal.find(e => e.id === command.entryId);
      if (!original) fail('ENTRY_NOT_FOUND', 'The original entry does not exist in this scope.');
      if (original.reversalOf || state.journal.some(e => e.reversalOf === original.id)) fail('ALREADY_REVERSED', 'This entry has already been reversed or is a reversal.');
      approved();
      document.amount = entryTotals(original.lines).debit;
      document.description = `Reversal of ${original.id}: ${command.reason}`;
      document.originalDocumentId = original.sourceDocumentId;
      post(next, document, original.lines.map(l => line(l.account, l.credit, l.debit)), command, { reversalOf: original.id, reason: command.reason });
      const after = summarize(next);
      if ([after.ar, after.deposits, after.customerCredits].some(v => v < 0)) fail('DEPENDENT_POSTINGS', 'Reverse dependent applications or receipts before reversing this source entry.');
      break;
    }
    case 'lockPeriod':
      approved();
      if (!/^\d{4}-\d{2}$/.test(command.period ?? '') || !Object.prototype.hasOwnProperty.call(state.periods, command.period)) fail('INVALID_PERIOD', 'Select an existing accounting period.');
      if (state.periods[command.period] !== 'open') fail('PERIOD_LOCKED', 'The period is already closed.');
      next.periods[command.period] = 'closed';
      document.status = 'approved'; document.period = command.period;
      break;
  }
  next.documents.push(document);
  next.outbox.push({ id: `event-${state.revision + 1}`, transactionId, type: `${command.type}.${document.status}`, sourceDocumentId: document.id, journalEntryId: document.journalEntryId ?? null, tenantId: state.tenantId, entityId: state.entityId, occurredAt: command.timestamp, status: 'pending' });
  next.audit.push({ id: `audit-${state.revision + 1}`, actorId: actor.id, authority: [...actor.permissions], action: command.type, sourceDocumentId: document.id, transactionId, timestamp: command.timestamp, beforeRevision: state.revision, afterRevision: state.revision + 1, idempotencyKey: command.idempotencyKey, reversalOf: command.entryId ?? null });
  next.idempotency[input.idempotencyKey] = { fingerprint, transactionId, sourceDocumentId: document.id };
  next.revision = state.revision + 1;
  // Validate the entire reconstructed ledger before publishing any source or event change.
  next.journal.forEach(e => entryTotals(e.lines));
  trialBalance(next);
  return freeze(next);
}

export function trialBalance(state, { cutoff, includeZero = false } = {}) {
  if (cutoff) isoDate(cutoff);
  const rows = Object.entries(ACCOUNTS).map(([account, definition]) => {
    const value = balance(state, account, cutoff);
    return { account, ...definition, debit: Math.max(value, 0), credit: Math.max(-value, 0), balance: value };
  }).filter(row => includeZero || row.balance !== 0);
  if (sum(rows.map(r => r.debit)) !== sum(rows.map(r => r.credit))) fail('UNBALANCED_LEDGER', 'The trial balance is not balanced.');
  return rows;
}

export function summarize(state, { cutoff } = {}) {
  if (cutoff) isoDate(cutoff);
  const bal = account => balance(state, account, cutoff);
  const approvedChanges = sum(state.job.approvedChanges.filter(c => !cutoff || state.documents.find(d => d.id === c.id)?.accountingDate <= cutoff).map(c => c.amount));
  const revisedContract = add(state.job.originalContract, approvedChanges);
  const actualCost = sum(['materials', 'subcontract', 'labor'].map(bal));
  const remainingForecast = sum(Object.entries(state.job.budget).map(([a, budget]) => Math.max(0, budget - bal(a))));
  const forecastCost = add(actualCost, remainingForecast);
  const grossProfit = add(revisedContract, -forecastCost);
  const earned = 0 - bal('revenue');
  const includedDocs = state.documents.filter(d => !cutoff || d.accountingDate <= cutoff);
  const invoiceDocs = includedDocs.filter(d => d.type === 'completeInvoice');
  const reversed = new Set(state.journal.filter(e => e.reversalOf && (!cutoff || e.accountingDate <= cutoff)).map(e => e.reversalOf));
  const billed = sum(invoiceDocs.filter(d => !reversed.has(d.journalEntryId)).map(d => d.amount));
  const cash = bal('cash');
  return {
    originalContract: state.job.originalContract, approvedChanges, pendingChanges: state.job.pendingChanges,
    revisedContract, originalBudget: state.job.originalBudget, actualCost, remainingForecast,
    remainingCommitted: 0, uncommittedCostToComplete: remainingForecast, forecastCost,
    grossProfit, forecastGrossProfit: grossProfit, actualGrossProfit: earned - actualCost,
    margin: revisedContract === 0 ? null : grossProfit / revisedContract * 100,
    markup: forecastCost === 0 ? null : grossProfit / forecastCost * 100,
    earned, billed, collected: cash, deposits: 0 - bal('deposits'), customerCredits: 0 - bal('customerCredits'),
    ar: bal('ar'), retainage: bal('retainage'), ap: 0 - bal('ap'), payroll: 0 - bal('payroll'), cash,
    cashExposure: add(sum([-bal('ap'), -bal('payroll')]), -cash),
    underOverBilling: earned - billed,
    reconciled: state.reconciliation?.status === 'reconciled' && (!cutoff || state.reconciliation.accountingDate <= cutoff) && state.reconciliation.bookBalance === cash,
    journalCount: state.journal.filter(e => !cutoff || e.accountingDate <= cutoff).length,
    policyVersion: state.policyVersion, accountingBasis: 'accrual', cutoff: cutoff ?? state.businessDate,
  };
}

/** Extra fixtures are isolated accounting scenarios, not claims of UI workflow support. */
export function runFixtures() {
  const results = [];
  const check = (name, assumption, work) => {
    try {
      const { actual, expected, detail } = work();
      results.push({ name, assumption, passed: stable(actual) === stable(expected), actual, expected, detail: detail ?? '' });
    } catch (error) { results.push({ name, assumption, passed: false, error: error.message }); }
  };
  const fixture = () => {
    const journal = [];
    return {
      journal,
      post(lines, extra = {}) { entryTotals(lines); journal.push({ id: `fixture-${journal.length + 1}`, accountingDate: '2026-10-15', lines, ...extra }); },
      bal(account) { return balance({ journal }, account); },
      balanced() { return trialBalance({ journal }).reduce((n, r) => n + r.debit - r.credit, 0) === 0; },
    };
  };
  check('Accepted completion: $30,000 + $2,000 change', 'USD, no sales tax, retainage, or FX. Revenue recognized only at accepted completion. Costs remain unpaid; overhead is excluded.', () => {
    let state = createDemoState();
    while (getNextAction(state)) state = executeCommand(state, getNextAction(state));
    const m = summarize(state);
    return { actual: { grossProfit: m.grossProfit, margin: m.margin, ar: m.ar, deposits: m.deposits, ap: m.ap, payroll: m.payroll, receipts: m.collected, reconciled: m.reconciled }, expected: { grossProfit: 1500000, margin: 46.875, ar: 0, deposits: 0, ap: 1200000, payroll: 500000, receipts: 3200000, reconciled: true } };
  });
  check('Progress billing with 10% retainage', 'A separately approved progress-recognition policy supports $100,000 earned revenue; invoicing alone does not establish recognition. The invoice is $90,000 collectible plus $10,000 retained.', () => {
    const f = fixture(); f.post([line('ar', 9000000), line('retainage', 1000000), line('revenue', 0, 10000000)]);
    const initiallyCollectible = f.bal('ar'), initiallyRetained = f.bal('retainage');
    f.post([line('ar', 1000000), line('retainage', 0, 1000000)]);
    return { actual: { initiallyCollectible, initiallyRetained, releasedReceivable: f.bal('ar'), retainedAfterRelease: f.bal('retainage'), balanced: f.balanced() }, expected: { initiallyCollectible: 9000000, initiallyRetained: 1000000, releasedReceivable: 10000000, retainedAfterRelease: 0, balanced: true } };
  });
  check('Insurance carrier and homeowner split', 'The homeowner owes one accepted $30,000 completion invoice; the carrier is a payer, not a second debtor. Carrier pays $25,000; homeowner pays $5,000.', () => {
    const f = fixture(); f.post([line('ar', 3000000), line('revenue', 0, 3000000)]);
    f.post([line('cash', 2500000), line('ar', 0, 2500000)], { payer: 'carrier' });
    f.post([line('cash', 500000), line('ar', 0, 500000)], { payer: 'homeowner' });
    return { actual: { cash: f.bal('cash'), ar: f.bal('ar'), revenue: -f.bal('revenue'), balanced: f.balanced() }, expected: { cash: 3000000, ar: 0, revenue: 3000000, balanced: true } };
  });
  check('Partial purchase receipt and three-way match', '100 stock units ordered at $50 each. Receive and match 40 units; 60 remain a commitment. Receipt creates inventory/GRNI, and the matched bill clears GRNI. No job expense until consumption.', () => {
    const f = fixture(); f.post([line('inventory', 200000), line('grni', 0, 200000)]);
    const grniBeforeBill = -f.bal('grni'); f.post([line('grni', 200000), line('ap', 0, 200000)]);
    return { actual: { inventory: f.bal('inventory'), grniBeforeBill, grniAfterBill: f.bal('grni'), ap: -f.bal('ap'), jobCost: f.bal('materials'), remainingCommitment: 60 * 5000 }, expected: { inventory: 200000, grniBeforeBill: 200000, grniAfterBill: 0, ap: 200000, jobCost: 0, remainingCommitment: 300000 } };
  });
  check('Partial supplier return and vendor credit', 'Ten stock units received and billed at $100; return two unused units. Approved vendor credit reduces AP and inventory by $200. No revenue recognition event.', () => {
    const f = fixture(); f.post([line('inventory', 100000), line('ap', 0, 100000)]); f.post([line('ap', 20000), line('inventory', 0, 20000)]);
    return { actual: { inventory: f.bal('inventory'), ap: -f.bal('ap'), balanced: f.balanced() }, expected: { inventory: 80000, ap: 80000, balanced: true } };
  });
  check('Customer overpayment', 'Accepted completion invoice is $1,000. A $1,200 receipt settles $1,000 AR and holds $200 as a refundable customer credit liability.', () => {
    const f = fixture(); f.post([line('ar', 100000), line('revenue', 0, 100000)]); f.post([line('cash', 120000), line('ar', 0, 100000), line('customerCredits', 0, 20000)]);
    return { actual: { ar: f.bal('ar'), cash: f.bal('cash'), customerCredit: -f.bal('customerCredits'), revenue: -f.bal('revenue') }, expected: { ar: 0, cash: 120000, customerCredit: 20000, revenue: 100000 } };
  });
  check('Approved customer credit memo', 'A $1,000 accepted-completion invoice receives a $100 approved price concession before collection; this reduces the transaction price and revenue, not bad-debt expense.', () => {
    const f = fixture(); f.post([line('ar', 100000), line('revenue', 0, 100000)]); f.post([line('revenue', 10000), line('ar', 0, 10000)]);
    return { actual: { ar: f.bal('ar'), revenue: -f.bal('revenue'), balanced: f.balanced() }, expected: { ar: 90000, revenue: 90000, balanced: true } };
  });
  check('Foreign currency settlement and explicit rate', 'EUR 1,000 supplier material bill: USD 1.10/EUR on receipt and USD 1.12/EUR at settlement. Exact rational rates, cents rounded half away from zero. Rate source: synthetic fixture, 2026-10-15.', () => {
    const f = fixture(); const foreignCents = 100000; const invoiceUsd = roundRatio(foreignCents, 110, 100); const settledUsd = roundRatio(foreignCents, 112, 100);
    f.post([line('materials', invoiceUsd), line('ap', 0, invoiceUsd)], { currency: 'EUR', transactionAmount: foreignCents, functionalAmount: invoiceUsd, reportingAmount: invoiceUsd, rate: { numerator: 110, denominator: 100, source: 'synthetic', date: '2026-10-15' } });
    f.post([line('ap', invoiceUsd), line('fxLoss', settledUsd - invoiceUsd), line('cash', 0, settledUsd)], { currency: 'EUR', transactionAmount: foreignCents, functionalAmount: settledUsd, reportingAmount: settledUsd, rate: { numerator: 112, denominator: 100, source: 'synthetic', date: '2026-10-15' } });
    return { actual: { ap: f.bal('ap'), cashPaid: -f.bal('cash'), loss: f.bal('fxLoss'), balanced: f.balanced() }, expected: { ap: 0, cashPaid: 112000, loss: 2000, balanced: true } };
  });
  check('Closed-period correction with linked reversal', 'September material expense is preserved after close. Reversal dated in September is rejected; a controller posts a linked reversal in the open October period.', () => {
    let s = createDemoState(); s = executeCommand(s, { type: 'materials', amount: 100000, approved: true, accountingDate: '2026-09-30', idempotencyKey: 'prior-bill' });
    const original = stable(s.journal[0]); s = executeCommand(s, { type: 'lockPeriod', period: '2026-09', approved: true, idempotencyKey: 'close-september' });
    let blocked = false; try { executeCommand(s, { type: 'reverse', entryId: s.journal[0].id, approved: true, reason: 'Incorrect receipt', accountingDate: '2026-09-30', idempotencyKey: 'blocked' }); } catch (e) { blocked = e.code === 'PERIOD_LOCKED'; }
    s = executeCommand(s, { type: 'reverse', entryId: s.journal[0].id, approved: true, reason: 'Incorrect receipt', idempotencyKey: 'open-period-correction' });
    return { actual: { blocked, unchangedOriginal: stable(s.journal[0]) === original, linked: s.journal[1].reversalOf === s.journal[0].id, currentCost: summarize(s).actualCost, septemberCost: summarize(s, { cutoff: '2026-09-30' }).actualCost }, expected: { blocked: true, unchangedOriginal: true, linked: true, currentCost: 0, septemberCost: 100000 } };
  });
  check('Multi-entity intercompany elimination', '100%-owned USD entities, no FX or profit-in-inventory. A $10,000 intercompany roofing service is earned by A and expensed by B. Consolidation-only entries eliminate matched balances and intercompany revenue/expense.', () => {
    const a = fixture(), b = fixture(), consolidation = fixture();
    a.post([line('dueFrom', 1000000), line('revenue', 0, 1000000)], { entityId: 'A' });
    b.post([line('subcontract', 1000000), line('dueTo', 0, 1000000)], { entityId: 'B' });
    for (const entry of [...a.journal, ...b.journal]) consolidation.post(entry.lines, { entityId: entry.entityId });
    consolidation.post([line('dueTo', 1000000), line('dueFrom', 0, 1000000)], { book: 'consolidation-only' });
    consolidation.post([line('revenue', 1000000), line('subcontract', 0, 1000000)], { book: 'consolidation-only' });
    return { actual: { dueFrom: consolidation.bal('dueFrom'), dueTo: consolidation.bal('dueTo'), revenue: consolidation.bal('revenue'), cost: consolidation.bal('subcontract'), aStillHasReceivable: a.bal('dueFrom'), balanced: consolidation.balanced() }, expected: { dueFrom: 0, dueTo: 0, revenue: 0, cost: 0, aStillHasReceivable: 1000000, balanced: true } };
  });
  return results;
}
