import assert from 'node:assert/strict';
import test from 'node:test';
import {afterReportedRelease,instrumentCommand,learnedReleaseDate,validHeldInstrumentTotals,validInstrumentStatus,verifyInstrumentHistory} from '../src/lib/check-instrument-status.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const digest=n=>n.toString(16).padStart(64,'0');
const pin=n=>({id:id(n),revision:n,sha256:digest(n)});
const source=(n,amount)=>({...pin(n),checkId:id(10+n),kind:'joint_check',holder:'Bank',checkReference:'H-'+n,
  checkDate:'2026-10-01',sourceReference:'Actual check',faceCents:amount,remainingCents:amount,releasedCents:'0'});
const original=source(1,'10000'),other=source(2,'6000'),unrelated=source(3,'200');
const evidence={kind:'external_reference',reference:'Stop letter',sha256:null};
const event=(n,action,data)=>({...pin(n),action,caseId:original.checkId,actor:'collections',createdAt:'2026-11-15T12:00:00Z',data});
const stop=event(4,'record_check_stop',{instrument:original,stopDate:'2026-11-02',reason:'Issuer stopped original',evidence});
const link=event(5,'link_replacement_check',{stop:pin(4),instrument:other,sourceReference:'Replacement letter'});
const stamped=e=>({...e.data,actor:e.actor,createdAt:e.createdAt,event:{id:e.id,revision:e.revision,sha256:e.sha256}});
const entry=e=>({...stamped(e),status:'recorded',voided:null});
const stopped=afterReportedRelease({status:'stopped',stop:entry(stop),replacement:null},original);
const reissued=afterReportedRelease({...stopped,status:'reissued',replacement:entry(link)},original);
test('sources and amounts exclude stopped and superseded money from usable held amounts',()=>{
  assert.ok(validInstrumentStatus(stopped,original));assert.ok(validInstrumentStatus(reissued,original));
  assert.equal(reissued.disputedCents,'4000');assert.equal(reissued.supersededCents,'6000');
  const items=[original,other,unrelated],group={items,instrumentStatuses:{[original.checkId]:reissued},availableCents:'6200',supersededCents:'6000',disputedCents:'4000'};
  const cases=[{case:{caseId:original.checkId},instrumentStatus:reissued}];
  assert.ok(validHeldInstrumentTotals(group,cases));
  assert.equal(validHeldInstrumentTotals({...group,availableCents:'16200'},cases),false);
  assert.equal(validHeldInstrumentTotals({...group,items:[original,unrelated]},cases),false);
  assert.equal(validHeldInstrumentTotals({items},cases),false);
  assert.equal(validInstrumentStatus({...reissued,disputedCents:'0'},original),false);
  const reduced={...original,revision:3,remainingCents:'4500',releasedCents:'5500'};
  const adjusted=afterReportedRelease(reissued,reduced);
  assert.ok(validInstrumentStatus(adjusted,reduced));assert.equal(adjusted.supersededCents,'4500');assert.equal(adjusted.disputedCents,'0');
});
test('a correction keeps earlier stop and replacement evidence in order',()=>{
  const undoLink=event(6,'void_replacement_link',{linkSha256:link.sha256,reason:'Duplicate link',sourceReference:'Issuer correction'});
  const undoStop=event(7,'void_check_stop',{stopSha256:stop.sha256,reason:'Stop corrected',evidence});
  const voided=(v,e,source)=>({...v,status:'voided',voided:{reason:e.data.reason,...source,actor:e.actor,createdAt:e.createdAt,event:pin(e.revision)}});
  const closed={stops:[voided(entry(stop),undoStop,{evidence})],replacements:[voided(entry(link),undoLink,{sourceReference:'Issuer correction'})]};
  assert.ok(verifyInstrumentHistory(closed,afterReportedRelease(null,original),original,[stop,link,undoLink,undoStop]));
  assert.equal(verifyInstrumentHistory(closed,afterReportedRelease(null,original),original,[stop,link,undoStop,undoLink]),false);
  assert.equal(verifyInstrumentHistory({...closed,replacements:[]},afterReportedRelease(null,original),original,[stop,link,undoLink,undoStop]),false);
});
test('late release observations require the actual learned date and a release before the stop',()=>{
  assert.deepEqual(learnedReleaseDate(stopped,'2026-11-01','2026-11-09','2026-11-15'),{learnedDate:'2026-11-09'});
  assert.throws(()=>learnedReleaseDate(stopped,'2026-11-02','2026-11-09','2026-11-15'));
  assert.throws(()=>learnedReleaseDate(stopped,'2026-11-01','2026-10-31','2026-11-15'));
  assert.throws(()=>learnedReleaseDate(stopped,'2026-11-01','2026-11-16','2026-11-15'));
  assert.deepEqual(learnedReleaseDate(null,'2026-11-01','','2026-11-15'),{});
});
test('replacement requires an exact selected instrument from the same claim and branch',()=>{
  const scope={claimId:id(21),branchId:id(22),jobId:id(23)},report={case:scope,caseId:original.checkId,revision:4,sha256:stop.sha256,currentCheck:original,canManageInstrument:true,instrumentStatus:stopped};
  const form={action:'link_replacement_check',replacementSha256:other.sha256,sourceReference:'Issuer notice'},candidate={...other,...scope};
  assert.equal(instrumentCommand(report,form,candidate).replacementCheckId,other.checkId);
  for(const target of [{...candidate,claimId:id(24)},{...candidate,branchId:id(24)},original,{...candidate,sha256:digest(21)}])
    assert.throws(()=>instrumentCommand(report,form,target));
});
