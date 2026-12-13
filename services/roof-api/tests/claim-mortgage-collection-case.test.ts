import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {claimCommand} from '../src/claims/service.js';
import {withScope} from '../src/db/scope.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';

test('opening pins the payer and observed balance of the exact held check; releases change only the live balance, including in handed-off files',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const empty=await f.get(f.C);assert.equal(empty.statusCode,200,empty.body);assert.equal(empty.json().case,null);assert.equal(empty.json().canOpen,true);
    assert.equal((await f.get(f.C,'reader')).json().canOpen,false);assert.equal((await f.get(f.C,'reviewer')).statusCode,403);
    assert.equal((await f.post(f.C,f.command(f.check),randomUUID(),'reader')).statusCode,403);
    assert.equal((await f.get(f.C,'offsite')).statusCode,404);
    const different=(await claimCommand(f.db.pool,f.writer,'create',{jobId:f.job.id,jobRevision:f.job.revision,data:{...f.claimData,claimReference:'Another claim'}},randomUUID())).result.record;
    assert.equal((await f.app.inject({url:'/v1/claims/'+different.id+f.C,headers:{authorization:'writer'}})).statusCode,404);
    const partial=await f.release(f.check,'FIRST', '5000');assert.equal(partial.statusCode,201,partial.body);const current=partial.json().event;
    assert.equal((await f.post(f.C,f.command(f.check))).statusCode,409);
    const cmd=f.command(current);assert.equal((await f.post(f.C,{...cmd,payerSourceReference:' '})).statusCode,400);
    const key=randomUUID(),race=await Promise.all([f.post(f.C,cmd,key),f.post(f.C,cmd,key)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,201]);
    const e=race[0]!.json().event,initial=(await f.get(f.C)).json();assert.equal(e.caseId,f.check.checkId);assert.equal(e.action,'open');assert.equal(initial.canOpen,false);
    assert.equal(initial.case.payerName,'Texas Storm Carrier');assert.equal(initial.case.payerSourceReference,cmd.payerSourceReference);assert.equal(initial.case.openedBy,f.writer.subject);
    assert.deepEqual(initial.case.heldCheck,initial.currentCheck);
    assert.deepEqual([initial.case.heldCheck.holder,initial.case.heldCheck.sourceReference,initial.case.heldCheck.faceCents,initial.case.heldCheck.remainingCents,initial.case.heldCheck.sha256],
      [f.register.holder,f.register.sourceReference,'12000','7000',current.sha256]);assert.equal(initial.case.jobId,f.job.id);
    assert.equal((await f.post(f.C,cmd)).statusCode,409);assert.equal((await f.post(f.C,{...cmd,payerName:'Changed'},key)).statusCode,409);
    const priorPreview=await f.get('/handoff');assert.equal(priorPreview.statusCode,200,priorPreview.body);
    const final=await f.release(current,'FINAL','7000');assert.equal(final.statusCode,201,final.body);
    const live=(await f.get(f.C,'reader')).json();assert.deepEqual(live.case,initial.case);assert.equal(live.currentCheck.remainingCents,'0');
    assert.equal(live.currentCheck.sha256,final.json().event.sha256);assert.deepEqual((await f.get(f.C+'/history')).json().items,[e]);
    assert.deepEqual((await f.post(f.C,cmd,key)).json(),{event:e,replayed:true});assert.deepEqual((await f.get('/mortgage-cases')).json().items,[initial.case]);
    const manifest=await collectionObservationsManifest(f.db.pool,f.writer);assert.deepEqual(manifest.mortgageCaseEvents?.map(v=>v.event),[e]);
    assert.equal((await f.post('/handoff/export',{expectedSha256:priorPreview.json().snapshotSha256})).statusCode,409);
    const preview=(await f.get('/handoff')).json();assert.deepEqual(preview.report.mortgageCases,[{case:live.case,currentCheck:live.currentCheck,events:[e]}]);
    const exported=await f.post('/handoff/export',{expectedSha256:preview.snapshotSha256});assert.equal(exported.statusCode,200,exported.body);
    assert.deepEqual(exported.json().report.mortgageCases,preview.report.mortgageCases);
    const cash=await withScope(f.db.pool,f.writer,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.cash_record)::int AS cash,(SELECT count(*) FROM roof_ops.bank_preparation_record)::int AS bank')).rows[0],true);
    assert.deepEqual(cash,{cash:0,bank:0});
  }finally{await f.close();}
});
test('each joint or mortgage check has one independent case; fully released checks cannot start one and paged selection preserves each identity',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const first=await f.post(f.C,f.command(f.check));assert.equal(first.statusCode,201,first.body);
    const joint=(await f.post(f.H,{...f.register,kind:'joint_check',checkReference:'JOINT-830'})).json().event,C=f.H+'/'+joint.checkId+'/mortgage-case';
    const distinct=await f.post(C,{...f.command(joint),payerName:'Other issuer'});assert.equal(distinct.statusCode,201,distinct.body);
    const closed=(await f.post(f.H,{...f.register,checkReference:'CLOSED-500',faceCents:'100'})).json().event;
    const settled=await f.release(closed,'COMPLETE','100');assert.equal(settled.statusCode,201,settled.body);const target=f.H+'/'+closed.checkId+'/mortgage-case';
    assert.equal((await f.get(target)).json().canOpen,false);assert.equal((await f.post(target,f.command(settled.json().event))).statusCode,409);
    const page=(await f.get('/mortgage-cases?limit=1')).json(),next=(await f.get('/mortgage-cases?limit=1&afterId='+page.nextAfterId)).json();
    assert.equal(page.items.length,1);assert.equal(next.items.length,1);assert.equal(next.nextAfterId,null);
    assert.deepEqual([page.items[0].caseId,next.items[0].caseId],[f.check.checkId,joint.checkId].sort());assert.equal((await f.get(C)).json().case.heldCheck.kind,'joint_check');
  }finally{await f.close();}
});
