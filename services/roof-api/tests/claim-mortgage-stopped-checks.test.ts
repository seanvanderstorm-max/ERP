import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {withScope} from '../src/db/scope.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';
import {caseHead} from './helpers/mortgage-draw.js';

const oldDay='2020-06-01',stopDay='2020-06-20',proof={kind:'external_reference',reference:'Bank stop confirmation 501',sha256:null};
const stop=(h:Record<string,any>,check:Record<string,any>)=>({action:'record_check_stop',...caseHead(h),checkRevision:check.revision,
  checkSha256:check.sha256,stopDate:stopDay,reason:'Bank confirmed payment stopped',evidence:proof});
const link=(h:Record<string,any>,s:Record<string,any>,c:Record<string,any>)=>({action:'link_replacement_check',...caseHead(h),stopSha256:s.sha256,
  replacementCheckId:c.checkId,replacementRevision:c.revision,replacementSha256:c.sha256,sourceReference:'Lender reissue notice 702'});
test('a stop excludes disputed funds and counts a smaller independently registered replacement once; a documented earlier release reported later reduces just the remaining dispute',async()=>{
  const f=await mortgageCheckFixture({lossDate:oldDay});
  try{
    const open=(await f.post(f.C,f.command(f.check))).json().event,before=(await f.get('/handoff')).json().report.heldChecks;
    assert.equal(before.instrumentStatuses,undefined);const R=f.H+'/'+f.check.checkId+'/releases';
    const historical=(check:Record<string,any>,reference:string,releaseDate:string,amountCents:string)=>({...caseHead(check),claimSha256:f.register.claimSha256,
      releaseReference:reference,sourceReference:'Actual lender disbursement log '+reference,releaseDate,amountCents});
    const normal=await f.post(R,historical(f.check,'EARLY-1','2020-06-05','2000'));assert.equal(normal.statusCode,201,normal.body);const old=normal.json().event;
    assert.equal((await f.post(f.C,stop(open,f.check))).statusCode,409);
    assert.equal((await f.post(f.C,{...stop(open,old),stopDate:'2019-01-01'})).statusCode,400);
    assert.equal((await f.post(f.C,stop(open,old),randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),stopped=await f.post(f.C,stop(open,old),key);assert.equal(stopped.statusCode,201,stopped.body);const s=stopped.json().event;
    let status=(await f.get(f.C)).json().instrumentStatus;assert.deepEqual([status.status,status.availableCents,status.disputedCents,status.supersededCents],['stopped','0','10000','0']);
    assert.equal(status.stop.instrument.sha256,old.sha256);assert.equal(status.stop.stopDate,stopDay);
    for(const stamp of [stopDay,'2020-06-21'])assert.equal((await f.post(R,{...historical(old,'UNKNOWN-' + stamp,stamp,'1100'),learnedDate:'2020-06-25'})).statusCode,409);
    const late=historical(old,'LATE-1','2020-06-10','1100');
    assert.equal((await f.post(R,late)).statusCode,400);assert.equal((await f.post(R,{...late,learnedDate:'2020-06-02'})).statusCode,400);
    const replacement=(await f.post(f.H,{...f.register,checkReference:'REISSUED-41',checkDate:stopDay,faceCents:'8000'})).json().event;
    assert.equal((await f.post(f.C,link(s,s,old))).statusCode,409);
    const source=await f.post(f.C,link(s,s,replacement));assert.equal(source.statusCode,201,source.body);const l=source.json().event;
    let report=(await f.get('/handoff')).json().report;status=report.heldChecks.instrumentStatuses[f.check.checkId];
    assert.deepEqual([status.status,status.availableCents,status.supersededCents,status.disputedCents],['reissued','0','8000','2000']);
    assert.equal(report.heldChecks.availableCents,'8000');assert.equal(report.heldChecks.remainingCents,'18000');assert.equal(report.heldChecks.releasedCents,'2000');
    const saved=await f.post(R,{...late,learnedDate:'2020-06-25'});assert.equal(saved.statusCode,201,saved.body);
    assert.equal(saved.json().event.release.learnedDate,'2020-06-25');assert.equal((await f.post(R,{...historical(saved.json().event,'LATE-1','2020-06-10','1100'),learnedDate:'2020-06-25'})).statusCode,409);
    report=(await f.get('/handoff')).json().report;assert.deepEqual([report.heldChecks.availableCents,report.heldChecks.disputedCents,report.heldChecks.supersededCents,report.heldChecks.remainingCents],['8000','900','8000','16900']);
    assert.equal(report.mortgageCases[0].instrumentStatus.replacement.event.sha256,l.sha256);
    assert.deepEqual((await f.get(f.H+'/'+f.check.checkId)).json().instrumentStatus,report.mortgageCases[0].instrumentStatus);
    assert.deepEqual((await f.get(f.H)).json().instrumentStatuses[f.check.checkId],report.mortgageCases[0].instrumentStatus);
    assert.deepEqual((await f.post(f.C,stop(open,old),key)).json().event,s);
    const receipts=await collectionObservationsManifest(f.db.pool,f.writer);assert.deepEqual(receipts.mortgageCaseEvents?.slice(-2).map(r=>r.event.id),[s.id,l.id]);
    const pins=await withScope(f.db.pool,f.writer,async c=>(await c.query('SELECT stop_check_sha256,replacement_check_id,replacement_sha256 FROM roof_ops.mortgage_case_event WHERE case_id=$1 ORDER BY revision',[f.check.checkId])).rows,true);
    assert.deepEqual([pins[1].stop_check_sha256,pins[2].replacement_check_id,pins[2].replacement_sha256],[old.sha256,replacement.checkId,replacement.sha256]);
  }finally{await f.close();}
});
test('replacement chains reject shared instruments and cycles and can correct a mistaken linkage and stop while preserving both notices',async()=>{
  const f=await mortgageCheckFixture({lossDate:oldDay});
  try{
    const original=f.check,check=async(ref:string)=>(await f.post(f.H,{...f.register,checkReference:ref})).json().event;
    const b=await check('REISSUE-B'),c=await check('REISSUE-C'),d=await check('OTHER-D');
    const opened=async(v:Record<string,any>)=>{
      const path=f.H+'/'+v.checkId+'/mortgage-case',o=(await f.post(path,f.command(v))).json().event,s=await f.post(path,stop(o,v));assert.equal(s.statusCode,201,s.body);
      return {path,s:s.json().event};
    };
    const one=await opened(original),two=await opened(b),three=await opened(c),four=await opened(d);
    const first=await f.post(one.path,link(one.s,one.s,b));assert.equal(first.statusCode,201,first.body);
    const shared=await f.post(four.path,link(four.s,four.s,b));assert.equal(shared.statusCode,409);
    const nxt=await f.post(two.path,link(two.s,two.s,c));assert.equal(nxt.statusCode,201,nxt.body);
    assert.equal((await f.post(three.path,link(three.s,three.s,original))).statusCode,409);
    const l=first.json().event,voidStop={action:'void_check_stop',...caseHead(l),stopSha256:one.s.sha256,reason:'Clerical error on original notice',evidence:{...proof,reference:'Bank correction letter 90'}};
    assert.equal((await f.post(one.path,voidStop)).statusCode,409);
    const undo={action:'void_replacement_link',...caseHead(l),linkSha256:l.sha256,reason:'Wrong replacement selected',sourceReference:'Correcting notice 19'};
    const u=await f.post(one.path,undo);assert.equal(u.statusCode,201,u.body);
    const after=(await f.get(one.path)).json();assert.equal(after.instrumentStatus.status,'stopped');assert.equal(after.instrumentStatus.disputedCents,original.faceCents);
    assert.equal(after.case.instrumentHistory.replacements[0].voided.event.sha256,u.json().event.sha256);
    const corrected=await f.post(one.path,{...voidStop,...caseHead(u.json().event)});assert.equal(corrected.statusCode,201,corrected.body);
    const cleared=(await f.get(one.path)).json();assert.equal(cleared.instrumentStatus.status,'active');assert.equal(cleared.instrumentStatus.availableCents,original.faceCents);
    assert.equal(cleared.case.instrumentHistory.stops[0].voided.event.sha256,corrected.json().event.sha256);
    assert.equal((await f.post(four.path,link(four.s,four.s,b))).statusCode,201);
    const totals=(await f.get('/handoff')).json().report.heldChecks;
    assert.deepEqual([totals.remainingCents,totals.availableCents,totals.disputedCents,totals.supersededCents],['48000','12000','12000','24000']);
  }finally{await f.close();}
});
