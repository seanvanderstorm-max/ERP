import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {fileHead} from './helpers/depreciation-file.js';
import {assignmentPath,assignPolicy} from './helpers/wip-assignment.js';
import {assignedWorkpaper,bridgePath,changePath} from './helpers/wip-price.js';
import {wipSaved} from './helpers/wip-workpaper.js';

test('the comparison explains exactly when a signed addition became effective, when it was replaced by a signed deduction, and what the earlier saved cutoff actually contained',async()=>{
  const f=await assignedWorkpaper('2025-10-31'),early='2025-09-30',E=bridgePath+early,compare=(d:string)=>f.get(f.B+'/effective-dates?fromDate='+d);
  try{
    const map=wipSaved(await f.post(assignmentPath+'/'+early,assignPolicy(f.obligations,f.policy,f.review)));
    const observed={...f.observed('CO main','1250000','e'.repeat(64)),signedDate:'2025-09-02',effectiveDate:'2025-09-30'};
    const a=wipSaved(await f.post(changePath,observed)),first=wipSaved(await f.verify(a)),earlyView=(await f.get(E)).json(),earlier=wipSaved(await f.post(E,f.bridgeCommand(earlyView)));
    const successor=wipSaved(await f.post(changePath+'/'+a.changeId,{...observed,...fileHead(first),signedDate:'2025-10-10',effectiveDate:'2025-10-20',amountCents:'-300000',
      evidence:{...observed.evidence,sha256:'a'.repeat(64)},reason:'Signed deduction replaced previous addition.'}));
    let r=(await compare(early)).json().comparison;assert.equal(r.movements[0].kind,'unchanged');assert.equal(r.closingDeltaCents,'0');
    const reviewed=wipSaved(await f.verify(successor));r=(await compare(early)).json().comparison;
    assert.equal(r.from.basis,'assigned');assert.equal(r.from.assignment.sha256,map.sha256);assert.equal(r.from.saved.sha256,earlier.sha256);
    assert.equal(r.from.closingCents,'11250000');assert.equal(r.to.closingCents,'9700000');assert.equal(r.closingDeltaCents,'-1550000');assert.equal(r.openingDeltaCents,'0');
    const [m]=r.movements;assert.deepEqual([m.kind,m.before.sha256,m.after.sha256,m.before.effectiveDate,m.after.effectiveDate,m.after.verifiedAt],['revised',first.sha256,reviewed.sha256,'2025-09-30','2025-10-20',reviewed.createdAt]);
    assert.equal(m.deltaCents,'-1550000');assert.equal(r.changeDeltaCents,m.deltaCents);
    assert.equal((await f.app.inject({url:m.before.apiPath,headers:{authorization:'writer'}})).json().event.sha256,first.sha256);assert.equal((await f.get(E+'/revisions/1')).json().event.data.closingCents,'11250000');
    const {sha256,...rest}=r;assert.equal(sha256,proposalHash(rest));assert.deepEqual((await compare(early)).json().comparison,r);
    const prior=(await compare('2025-09-29')).json().comparison;assert.equal(prior.from.basis,'same_contract');assert.equal(prior.from.assignment.sha256,f.assignment.sha256);
    assert.equal(prior.from.saved,null);assert.equal(prior.from.closingCents,'10000000');assert.equal(prior.movements[0].kind,'entered');assert.equal(prior.movements[0].before,null);
    assert.equal((await compare('2025-10-20')).json().comparison.closingDeltaCents,'0');
    const beforeSigning=(await compare('2019-12-31')).json().comparison;assert.equal(beforeSigning.from.basis,'before_contract');
    assert.equal(beforeSigning.from.openingCents,null);assert.equal(beforeSigning.closingDeltaCents,null);assert.equal(beforeSigning.from.base,null);
    assert.equal((await compare(f.cutoff)).statusCode,400);assert.equal((await compare('2025-11-01')).statusCode,400);
    assert.equal((await f.get(bridgePath+'2025-09-29/effective-dates?fromDate=2025-09-01')).json().reason,'assignment_needed');
  }finally{await f.close();}
});
test('two independently assigned signed bases produce separate opening price and change movements so an amendment already included in the replacement is counted once',async()=>{
  const f=await assignedWorkpaper('2025-08-15'),to='2025-10-31',B=bridgePath+to;
  try{
    const term={...f.observed('Second roof layer','150000','6'.repeat(64)),signedDate:'2025-07-02',effectiveDate:'2025-07-02'};
    const change=wipSaved(await f.post(changePath,term));wipSaved(await f.verify(change));const early=(await f.get(f.B)).json(),prior=wipSaved(await f.post(f.B,f.bridgeCommand(early)));
    const proposed=wipSaved(await f.post('/signed-base',{...f.baseInput,...fileHead(f.signed),signedDate:'2025-09-01',
      originalAmountCents:'10150000',contractReference:'Restated agreement including second layer',evidence:{...f.baseInput.evidence,sha256:'8'.repeat(64)}}));
    const next=wipSaved(await f.post('/signed-base',{action:'verify',...fileHead(proposed),reviewNote:'Price restatement signed by customer.'},randomUUID(),'reviewer'));
    const oldFacts=(await f.get(f.W)).json().latest,body={...f.cite,...fileHead(oldFacts),baseRevision:next.revision,baseSha256:next.sha256,reason:'Transcribe the restated and signed roof agreement.'};
    const facts=wipSaved(await f.post(f.W,body));const o=wipSaved(await f.post('/wip-workpaper/obligations',{action:'assign_obligations',...fileHead(f.obligations),factsRevision:facts.revision,
      factsSha256:facts.sha256,obligations:f.obligations.data.obligations,reason:'Carry supported work into the restated agreement.'}));
    wipSaved(await f.post(assignmentPath+'/'+to,assignPolicy(o,f.policy,f.review)));
    const r=(await f.get(B+'/effective-dates?fromDate='+f.cutoff)).json().comparison;assert.equal(r.from.saved.sha256,prior.sha256);
    assert.equal(r.from.base.sha256,f.signed.sha256);assert.equal(r.to.base.sha256,next.sha256);
    assert.equal(r.openingDeltaCents,'150000');assert.equal(r.changeDeltaCents,'-150000');assert.equal(r.closingDeltaCents,'0');
    assert.equal(r.movements[0].kind,'removed');assert.equal(r.movements[0].before.amountCents,'150000');assert.equal(r.movements[0].after,null);
  }finally{await f.close();}
});
