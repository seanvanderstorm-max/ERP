import assert from 'node:assert/strict';
import test from 'node:test';
import {availableCashSections} from '../src/lib/cash-sections.mjs';
import {validateCostPage} from '../src/lib/comparative-job-costs.mjs';
import {overviewWorkspaces} from '../src/lib/workspace-overview.mjs';

test('cash sections reflect the grants of each underlying workspace',()=>{
  const jobAccess=overviewWorkspaces.find(w=>w.page==='Job costs').grants;
  const billingAccess=overviewWorkspaces.find(w=>w.page==='Customer billing').grants;
  const ids=grants=>availableCashSections(grants).map(t=>t.id);
  assert.deepEqual(ids(['cash:read','cost:read']),[]);
  assert.deepEqual(ids([...jobAccess,'finance:read']),['costs']);
  assert.deepEqual(ids([...billingAccess,'cash:read']),['forecast','costs']);
  assert.deepEqual(ids([...billingAccess,'cash:read','ar-shadow:read']),['forecast','payments','costs']);
});

test('job costs preserve missing evidence, exact cents and a positive overrun',()=>{
  const cutoff='2025-12-31';
  const row={jobId:'job-1',title:'Warehouse roof',cutoff,budgetCents:'9007199254740993000',actualCents:'9007199254740993047',varianceCents:'47'};
  const read=patch=>validateCostPage({financialEffect:'none',items:[{...row,...patch}]},cutoff);
  assert.equal(read({})[0].varianceCents,'47');
  assert.equal(read({budgetCents:'0',actualCents:'0',varianceCents:'0'})[0].actualCents,'0');
  assert.equal(read({actualCents:null,varianceCents:null})[0].varianceCents,null);
  assert.throws(()=>read({actualCents:null,varianceCents:'0'}));
  assert.throws(()=>read({varianceCents:'-47'}));
  assert.throws(()=>read({cutoff:'2026-01-31'}));
});
