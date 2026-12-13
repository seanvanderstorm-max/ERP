import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reconciliationCsv} from '../src/lib/retainage-reconciliation.mjs';

test('retainage CSV preserves cents, escapes spreadsheet formulas and distinguishes each side',()=>{
  const item={sourceReference:' =1+1',remainingCents:'9007199254740993',bucket:'91_plus'};
  const position={reference:'A,"B"',items:[item]};
  const csv=reconciliationCsv({asOf:'2026-11-19',customer:{positions:[position]},subcontractor:{positions:[position]}});
  assert.ok(csv.includes('"Customer receivable"')&&csv.includes('"Subcontractor payable"'));
  assert.ok(csv.includes('"\' =1+1"')&&csv.includes('"A,""B"""')&&csv.includes('"90071992547409.93"'));
});
