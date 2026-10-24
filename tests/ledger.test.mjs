import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDemoState, executeCommand, getNextAction, summarize,
  trialBalance, runFixtures, roundRatio, POLICY_VERSION,
} from '../src/lib/ledger.mjs';

const cmd = (type, extra = {}) => ({ type, idempotencyKey: `test:${type}`, approved: true, ...extra });
const executeNext = state => executeCommand(state, getNextAction(state));
function through(type) {
  let state = createDemoState();
  while (getNextAction(state)) {
    const action = getNextAction(state);
    state = executeCommand(state, action);
    if (action.type === type) return state;
  }
  return state;
}
function exactLedger(state) {
  for (const entry of state.journal) {
    assert.equal(entry.lines.reduce((sum, line) => sum + line.debit, 0), entry.lines.reduce((sum, line) => sum + line.credit, 0));
    for (const line of entry.lines) {
      assert.ok(Number.isSafeInteger(line.debit) && Number.isSafeInteger(line.credit));
      assert.ok((line.debit > 0 && line.credit === 0) || (line.credit > 0 && line.debit === 0));
    }
  }
  const rows = trialBalance(state);
  assert.equal(rows.reduce((sum, row) => sum + row.debit, 0), rows.reduce((sum, row) => sum + row.credit, 0));
}
function rejectedUnchanged(state, command, code) {
  const before = JSON.stringify(state);
  assert.throws(() => executeCommand(state, command), error => error.code === code);
  assert.equal(JSON.stringify(state), before, 'Failed command must not alter documents, journal, outbox, audit, revision, or idempotency');
}

test('signed contract and pending change do not post any financial effects', () => {
  const state = createDemoState();
  const metrics = summarize(state);
  assert.equal(state.journal.length, 0);
  assert.equal(state.outbox.length, 0);
  assert.equal(metrics.revisedContract, 3000000);
  assert.equal(metrics.pendingChanges, 0);
  for (const key of ['earned', 'billed', 'collected', 'cash', 'ar', 'ap', 'deposits', 'actualCost']) assert.equal(metrics[key], 0, key);
  assert.equal(metrics.forecastCost, 1700000);
  assert.equal(metrics.policyVersion, POLICY_VERSION);
});

test('complete vertical slice has expected financial results and exact trial balance', () => {
  const state = through('reconcile');
  const m = summarize(state);
  assert.deepEqual({ contract: m.revisedContract, cost: m.actualCost, forecast: m.forecastCost, profit: m.grossProfit, margin: m.margin, earned: m.earned, billed: m.billed, collected: m.collected, deposits: m.deposits, ar: m.ar, ap: m.ap, payroll: m.payroll, cash: m.cash, reconciled: m.reconciled }, { contract: 3200000, cost: 1700000, forecast: 1700000, profit: 1500000, margin: 46.875, earned: 3200000, billed: 3200000, collected: 3200000, deposits: 0, ar: 0, ap: 1200000, payroll: 500000, cash: 3200000, reconciled: true });
  assert.equal(state.journal.length, 7);
  assert.equal(state.revision, 9);
  assert.equal(getNextAction(state), null);
  const tb = trialBalance(state);
  assert.equal(tb.reduce((n, r) => n + r.debit, 0), 4900000);
  assert.equal(tb.reduce((n, r) => n + r.credit, 0), 4900000);
  exactLedger(state);
});

test('approved contract change is separate from revenue and all historic entries remain intact', () => {
  const state = through('labor');
  const oldJournal = JSON.stringify(state.journal);
  const changed = executeNext(state);
  assert.equal(summarize(changed).revisedContract, 3200000);
  assert.equal(summarize(changed).earned, 0);
  assert.equal(JSON.stringify(changed.journal), oldJournal);
  assert.equal(changed.documents.at(-1).status, 'approved');
});

test('invoice requires explicit accounting approval and completion evidence', () => {
  const state = through('approveChange');
  const action = getNextAction(state);
  rejectedUnchanged(state, { ...action, approved: false }, 'APPROVAL_REQUIRED');
  rejectedUnchanged(state, { ...action, accepted: false }, 'ACCEPTANCE_REQUIRED');
  rejectedUnchanged(state, { ...action, acceptanceEvidence: '' }, 'ACCEPTANCE_REQUIRED');
  rejectedUnchanged(state, { ...action, amount: 3100000 }, 'CONTRACT_MISMATCH');
  const invoiced = executeCommand(state, action);
  assert.equal(summarize(invoiced).earned, 3200000);
  assert.equal(summarize(invoiced).collected, 1000000);
  rejectedUnchanged(invoiced, { ...action, idempotencyKey: 'another-invoice', expectedRevision: invoiced.revision }, 'ALREADY_INVOICED');
});

test('posting publishes source, journal, outbox, and audit under one transaction', () => {
  const before = createDemoState();
  const after = executeNext(before);
  const doc = after.documents.at(-1), entry = after.journal.at(-1), event = after.outbox.at(-1), audit = after.audit.at(-1);
  assert.notStrictEqual(after, before);
  assert.equal(before.journal.length, 0);
  assert.equal(doc.journalEntryId, entry.id);
  assert.equal(entry.sourceDocumentId, doc.id);
  assert.equal(event.sourceDocumentId, doc.id);
  assert.equal(event.journalEntryId, entry.id);
  assert.equal(audit.sourceDocumentId, doc.id);
  assert.ok([entry, event, audit].every(value => value.transactionId === doc.transactionId));
  assert.equal(audit.actorId, 'user-controller');
  assert.deepEqual(audit.authority, ['*']);
  assert.equal(event.status, 'pending');
});

test('identical retry returns equivalent new state without duplicate ledger or outbox effects', () => {
  const state = createDemoState();
  const action = getNextAction(state);
  const once = executeCommand(state, action);
  const twice = executeCommand(once, action);
  assert.deepEqual(twice, once);
  assert.notStrictEqual(twice, once);
  assert.equal(twice.journal.length, 1);
  assert.equal(twice.outbox.length, 1);
  rejectedUnchanged(once, { ...action, amount: 1 }, 'IDEMPOTENCY_CONFLICT');
});

test('idempotency keys must exist and cannot access inherited object properties', () => {
  const state = createDemoState();
  for (const idempotencyKey of [undefined, '', '   ', '__proto__', 'constructor', 'prototype']) {
    rejectedUnchanged(state, cmd('deposit', { idempotencyKey }), 'IDEMPOTENCY_REQUIRED');
  }
  const safe = executeCommand(state, cmd('deposit', { idempotencyKey: 'toString' }));
  assert.equal(summarize(safe).cash, 1000000);
});

test('stale revision cannot over-apply a deposit after another application', () => {
  const state = through('completeInvoice');
  const revision = state.revision;
  const first = executeCommand(state, cmd('applyDeposit', { amount: 700000, expectedRevision: revision, idempotencyKey: 'application-A' }));
  rejectedUnchanged(first, cmd('applyDeposit', { amount: 700000, expectedRevision: revision, idempotencyKey: 'application-B' }), 'REVISION_CONFLICT');
  rejectedUnchanged(first, cmd('applyDeposit', { amount: 700000, expectedRevision: first.revision, idempotencyKey: 'application-B-refreshed' }), 'ALLOCATION_EXCEEDED');
  assert.equal(summarize(first).deposits, 300000);
  assert.equal(summarize(first).ar, 2500000);
});

test('tenant, entity, branch, job, known actor, and permission guards deny out-of-scope commands', () => {
  const state = createDemoState();
  for (const scope of [{ tenantId: 'other-tenant' }, { entityId: 'other-entity' }, { branchId: 'other-branch' }, { jobId: 'other-job' }, { actorId: 'unknown-user' }, { actorId: 'user-auditor' }, { actorId: 'user-foreman' }, { actor: { permissions: ['*'] } }]) {
    rejectedUnchanged(state, cmd('deposit', scope), 'ACCESS_DENIED');
  }
});

test('authorization is checked on replay as well as the first attempt', () => {
  const state = executeCommand(createDemoState(), cmd('deposit'));
  rejectedUnchanged(state, cmd('deposit', { actorId: 'user-auditor' }), 'ACCESS_DENIED');
});

test('closed accounting periods reject normal postings and backdated reversals', () => {
  let state = executeCommand(createDemoState(), cmd('materials', { accountingDate: '2026-09-30' }));
  state = executeCommand(state, cmd('lockPeriod', { period: '2026-09' }));
  rejectedUnchanged(state, cmd('labor', { accountingDate: '2026-09-30' }), 'PERIOD_LOCKED');
  rejectedUnchanged(state, cmd('reverse', { entryId: state.journal[0].id, reason: 'Wrong cost', accountingDate: '2026-09-30' }), 'PERIOD_LOCKED');
  rejectedUnchanged(state, cmd('labor', { accountingDate: '2027-01-01' }), 'PERIOD_LOCKED');
  const original = state.journal[0];
  const corrected = executeCommand(state, cmd('reverse', { entryId: original.id, reason: 'Wrong cost', accountingDate: '2026-10-15' }));
  assert.deepEqual(corrected.journal[0], original);
  assert.equal(corrected.journal[1].reversalOf, original.id);
  assert.equal(summarize(corrected).actualCost, 0);
  assert.equal(summarize(corrected, { cutoff: '2026-09-30' }).actualCost, 800000);
});

test('financial source history is deeply immutable; corrections append linked records', () => {
  const state = through('materials');
  assert.throws(() => { state.journal[0].lines[0].debit = 1; }, TypeError);
  assert.throws(() => { state.documents[1].amount = 1; }, TypeError);
  assert.throws(() => state.journal.pop(), TypeError);
  const corrected = executeCommand(state, cmd('reverse', { entryId: state.journal[1].id, reason: 'Incorrect supplier amount' }));
  assert.equal(corrected.journal.length, 3);
  assert.equal(corrected.journal.at(-1).reversalOf, state.journal[1].id);
  assert.equal(summarize(corrected).ap, 0);
  assert.equal(corrected.documents.at(-1).originalDocumentId, state.journal[1].sourceDocumentId);
  rejectedUnchanged(corrected, cmd('reverse', { entryId: state.journal[1].id, reason: 'Repeat reversal', idempotencyKey: 'repeat' }), 'ALREADY_REVERSED');
});

test('cannot reverse an applied deposit or paid invoice before dependent settlement is reversed', () => {
  const state = through('collect');
  const depositEntry = state.journal.find(e => state.documents.find(d => d.id === e.sourceDocumentId)?.type === 'deposit');
  const invoiceEntry = state.journal.find(e => state.documents.find(d => d.id === e.sourceDocumentId)?.type === 'completeInvoice');
  rejectedUnchanged(state, cmd('reverse', { entryId: depositEntry.id, reason: 'Wrong deposit' }), 'DEPENDENT_POSTINGS');
  rejectedUnchanged(state, cmd('reverse', { entryId: invoiceEntry.id, reason: 'Wrong invoice' }), 'DEPENDENT_POSTINGS');
});

test('zero, negative, fractional, non-finite, and unsafe amounts are rejected atomically', () => {
  const state = createDemoState();
  for (const amount of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '10000']) {
    rejectedUnchanged(state, cmd('deposit', { amount }), 'INVALID_AMOUNT');
  }
  const large = executeCommand(state, cmd('deposit', { amount: Number.MAX_SAFE_INTEGER - 10 }));
  rejectedUnchanged(large, cmd('deposit', { amount: 100, idempotencyKey: 'overflow' }), 'INVALID_AMOUNT');
});

test('money conversion preserves exact cents and symmetric rounding at half units', () => {
  assert.equal(roundRatio(1, 1, 2), 1);
  assert.equal(roundRatio(-1, 1, 2), -1);
  assert.equal(roundRatio(199, 1, 100), 2);
  assert.equal(roundRatio(-199, 1, 100), -2);
  assert.equal(roundRatio(100000, 112, 100), 112000);
  assert.equal(roundRatio(Number.MAX_SAFE_INTEGER, 1, 1), Number.MAX_SAFE_INTEGER);
  assert.throws(() => roundRatio(1, 1, 0), e => e.code === 'INVALID_RATE');
  assert.throws(() => roundRatio(Number.MAX_SAFE_INTEGER, 2, 1), e => e.code === 'INVALID_AMOUNT');
});

test('partial collections reconcile to AR and an overpayment is a liability, never extra revenue', () => {
  let state = through('applyDeposit');
  state = executeCommand(state, cmd('collect', { amount: 500000, payer: 'Carrier', idempotencyKey: 'insurance' }));
  assert.equal(summarize(state).ar, 1700000);
  state = executeCommand(state, cmd('collect', { amount: 1800000, payer: 'Homeowner', idempotencyKey: 'homeowner' }));
  assert.equal(summarize(state).ar, 0);
  assert.equal(summarize(state).cash, 3300000);
  assert.equal(summarize(state).customerCredits, 100000);
  assert.equal(summarize(state).earned, 3200000);
  assert.equal(state.documents.at(-1).unappliedAmount, 100000);
  exactLedger(state);
});

test('bank reconciliation references existing cash entries and cannot duplicate cash', () => {
  const state = through('collect');
  const beforeJournal = JSON.stringify(state.journal);
  const action = getNextAction(state);
  rejectedUnchanged(state, { ...action, amount: 3100000 }, 'RECONCILIATION_DIFFERENCE');
  const ids = state.journal.filter(e => e.lines.some(l => l.account === 'cash')).map(e => e.id);
  rejectedUnchanged(state, { ...action, matchedEntryIds: [ids[0], ids[0]] }, 'RECONCILIATION_MATCH');
  rejectedUnchanged(state, { ...action, matchedEntryIds: [ids[0], 'unknown-entry'] }, 'RECONCILIATION_MATCH');
  const reconciled = executeCommand(state, action);
  assert.equal(JSON.stringify(reconciled.journal), beforeJournal);
  assert.equal(summarize(reconciled).cash, 3200000);
  assert.equal(summarize(reconciled).reconciled, true);
  const laterReceipt = executeCommand(reconciled, cmd('collect', { amount: 10000, idempotencyKey: 'later-overpay' }));
  assert.equal(laterReceipt.reconciliation.status, 'stale');
  assert.equal(summarize(laterReceipt).reconciled, false);
});

test('document, accounting, service, due, and system dates remain distinct and validate', () => {
  const state = executeCommand(createDemoState(), cmd('materials', { documentDate: '2026-09-29', accountingDate: '2026-10-01', dueDate: '2026-10-29', servicePeriod: { start: '2026-09-20', end: '2026-09-25' } }));
  const d = state.documents.at(-1);
  assert.equal(d.documentDate, '2026-09-29');
  assert.equal(d.accountingDate, '2026-10-01');
  assert.equal(d.dueDate, '2026-10-29');
  assert.deepEqual(d.servicePeriod, { start: '2026-09-20', end: '2026-09-25' });
  assert.equal(d.createdAt, '2026-10-15T14:00:00.000Z');
  for (const date of ['2026-02-30', '2026-99-99', 'not-a-date', '2026-1-1']) rejectedUnchanged(createDemoState(), cmd('deposit', { accountingDate: date }), 'INVALID_DATE');
});

test('reports are reproducible at cutoff and preserve reversal lineage', () => {
  let state = executeCommand(createDemoState(), cmd('materials', { amount: 800000, accountingDate: '2026-09-30' }));
  const septemberTB = trialBalance(state, { cutoff: '2026-09-30' });
  state = executeCommand(state, cmd('reverse', { entryId: state.journal[0].id, reason: 'Correct October classification' }));
  assert.deepEqual(trialBalance(state, { cutoff: '2026-09-30' }), septemberTB);
  assert.equal(trialBalance(state).length, 0);
  assert.equal(summarize(state, { cutoff: '2026-09-30' }).actualCost, 800000);
});

test('deterministic command replay reconstructs every published record', () => {
  let original = createDemoState();
  const commands = [];
  while (getNextAction(original)) {
    const command = getNextAction(original);
    commands.push(command);
    original = executeCommand(original, command);
  }
  const replay = commands.reduce(executeCommand, createDemoState());
  assert.deepEqual(replay, original);
  assert.deepEqual(summarize(replay), summarize(original));
});

test('seeded property scenarios preserve exact balance, atomicity, and linked reversals', () => {
  let seed = 0xC0FFEE;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  for (let scenario = 0; scenario < 40; scenario++) {
    let state = createDemoState();
    const initial = state;
    const count = 5 + random() % 20;
    for (let i = 0; i < count; i++) {
      const type = ['materials', 'subcontract', 'labor'][random() % 3];
      const amount = 1 + random() % 1000000;
      const command = cmd(type, { amount, idempotencyKey: `scenario:${scenario}:${i}`, expectedRevision: state.revision });
      const prior = state;
      state = executeCommand(state, command);
      assert.deepEqual(executeCommand(state, command), state, 'Retries cannot add financial effects');
      assert.equal(prior.revision, i);
      exactLedger(state);
    }
    assert.equal(initial.journal.length, 0);
    const originals = [...state.journal];
    for (const entry of originals) {
      state = executeCommand(state, cmd('reverse', { entryId: entry.id, reason: 'Seeded correction scenario', idempotencyKey: `reverse:${scenario}:${entry.id}` }));
      exactLedger(state);
    }
    assert.equal(summarize(state).actualCost, 0);
    assert.equal(summarize(state).ap, 0);
    assert.equal(summarize(state).payroll, 0);
    assert.deepEqual(state.journal.slice(0, originals.length), originals);
    assert.equal(state.outbox.length, state.revision);
    assert.equal(state.audit.length, state.revision);
  }
});

test('all ten documented financial fixtures match exact expected outcomes', () => {
  const fixtures = runFixtures();
  assert.equal(fixtures.length, 10);
  for (const fixture of fixtures) {
    assert.ok(fixture.assumption.length > 40, 'Each fixture must document its recognition/valuation assumptions');
    assert.equal(fixture.passed, true, `${fixture.name}: ${JSON.stringify(fixture)}`);
    assert.deepEqual(fixture.actual, fixture.expected);
  }
});
