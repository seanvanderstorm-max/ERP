import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editionPair,validEditionComparison,differentEditionFields} from '../src/lib/claim-estimate-editions.mjs';
import {scopeLineKey} from '../src/lib/claim-roof-location.mjs';

const claim={id:'c',jobId:'j',branchId:'b'},kind='carrier_estimate';
const pin=(revision)=>({id:'r'+revision,revision,sha256:String(revision).repeat(64),sourceReference:'Sheet '+revision,estimateDate:'2026-11-20'});
const line=(code,roofLocation,amountCents)=>({code,description:'Ridge',roofLocation,amountCents});
const rf=line('RIDGE','East','1200'),lost=line('M','West','350'),added=line('M','Garage','500');
const mk=(before,after,status,changedFields=[])=>{const l=after??before;return {key:scopeLineKey(l.code,l.roofLocation),before,after,status,changedFields};};
const data={claimId:'c',jobId:'j',branchId:'b',kind,financialEffect:'none',from:pin(1),to:pin(3),
  fromSubtotalCents:'1550',toSubtotalCents:'1700',differenceCents:'150',
  lines:[mk(rf,{...rf,taxCents:'0',sourceLocator:'p. 2'},'changed',['sourceLocator','taxCents']),mk(lost,null,'removed'),mk(null,added,'added')]};

test('revision selectors accept old, nonadjacent revisions without a loaded history page',()=>{
  assert.deepEqual(editionPair('1','5001',9000),[1,5001]);
  for(const [a,b] of [['1','1'],['2001','2'],['0','1'],['1','9001'],['01','3'],['1.2','3']])
    assert.throws(()=>editionPair(a,b,9000));
});
test('checks exact old and new facts, edition identities, line movements and subtotal reconciliation',()=>{
  assert.equal(validEditionComparison(data,claim,kind,1,3),true);
  for(const patch of [{kind:'contractor_scope'},{from:pin(2)},{toSubtotalCents:'1701'},
    {lines:[{...data.lines[0],changedFields:[]},...data.lines.slice(1)]},
    {lines:[{...data.lines[0],key:'RIDGE'},...data.lines.slice(1)]},
    {lines:[...data.lines,data.lines[0]]}])
    assert.equal(validEditionComparison({...data,...patch},claim,kind,1,3),false);
  const evidence={takeoffId:'t',versionId:'v',revision:1,sha256:'hash'};
  assert.deepEqual(differentEditionFields({...rf,measurementEvidence:evidence},{...rf,measurementEvidence:{...evidence}}),[]);
  assert.deepEqual(differentEditionFields({...rf,measurementEvidence:evidence},{...rf,measurementEvidence:{...evidence,revision:2}}),['measurementEvidence']);
});
