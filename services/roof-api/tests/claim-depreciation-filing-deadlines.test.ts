import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {depreciationFixture,fileHead} from './helpers/depreciation-file.js';

const notice={action:'record_deadline',deadlineDate:'2033-10-01',noticeDate:'2020-03-01',issuerName:'Carrier property desk',sourceReference:'Carrier instructions, page 2'};
test('a depreciation filing deadline stays unknown until a dated carrier notice, and replacement and withdrawal preserve the original instructions',async()=>{
  const f=await depreciationFixture();
  try{
    assert.equal((await f.get(f.F)).json().canManageDeadline,false);
    const statement=await f.statement(null,'78000','Original settlement'),opening=(await f.post(f.F,f.open(statement))).json().event;
    const firstView=(await f.get(f.F)).json();assert.deepEqual(firstView.filingDeadline,{current:null,history:[]});assert.equal(firstView.file.filingDeadline,undefined);
    assert.equal(firstView.canManageDeadline,true);assert.equal((await f.get(f.F,'reader')).json().canManageDeadline,false);
    const command={...notice,...fileHead(opening)};assert.equal((await f.post(f.F,command,randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),results=await Promise.all([f.post(f.F,command,key),f.post(f.F,command,key)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,201]);
    const a=results[0]!.json().event;assert.equal(a.fileId,opening.id);assert.equal(a.data.previous,null);
    const changed={...notice,action:'replace_deadline',...fileHead(a),deadlineSha256:a.sha256,deadlineDate:'2034-10-05',noticeDate:'2020-04-02',
      issuerName:'Second carrier examiner',sourceReference:'Written extension 23',reason:'Carrier supplied a deadline extension'};
    const replacement=await f.post(f.F,changed);assert.equal(replacement.statusCode,201,replacement.body);const b=replacement.json().event;
    assert.equal(b.data.previous.sha256,a.sha256);
    await f.statement(statement,'45000','Revised carrier settlement');
    const dto=(await f.get(f.F)).json();assert.equal(dto.filingDeadline.current.event.sha256,b.sha256);assert.equal(dto.file.statement.sha256,statement.sha256);
    assert.equal(dto.file.recoverableMaximumCents,'78000');assert.equal(dto.filingDeadline.history[0].deadlineDate,notice.deadlineDate);
    const cancel={action:'withdraw_deadline',...fileHead(b),deadlineSha256:b.sha256,noticeDate:'2020-05-01',issuerName:'Carrier reconsideration desk',
      sourceReference:'Withdrawn extension 23',reason:'Deadline remains under carrier review'};
    assert.equal((await f.post(f.F,{...cancel,deadlineSha256:a.sha256})).statusCode,409);
    const withdrawn=await f.post(f.F,cancel);assert.equal(withdrawn.statusCode,201,withdrawn.body);const c=withdrawn.json().event;
    const reset=(await f.get(f.F)).json().filingDeadline;assert.equal(reset.current,null);assert.equal(reset.history.length,3);
    assert.equal(reset.history[2].deadlineDate,null);assert.equal(reset.history[2].previous.sha256,b.sha256);
    assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.filingDeadline,reset);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).depreciationFileEvents?.map(v=>v.event.id),[opening.id,a.id,b.id,c.id]);
    assert.deepEqual((await f.post(f.F,command,key)).json().event,a);
    const late=await f.post(f.F,{...notice,...fileHead(c),deadlineDate:'2020-01-20',noticeDate:'2020-01-28',sourceReference:'Reminder after original deadline'});
    assert.equal(late.statusCode,201,late.body);assert.equal(late.json().event.data.deadlineDate,'2020-01-20');
  }finally{await f.close();}
});
test('deadline changes require traceable carrier instructions and exact prior pins even under concurrent updates',async()=>{
  const f=await depreciationFixture();
  try{
    assert.equal((await f.post(f.F,{...notice,expectedRevision:0,expectedSha256:null})).statusCode,409);
    const s=await f.statement(null,'0','Source states zero'),opened=(await f.post(f.F,f.open(s))).json().event,cmd={...notice,...fileHead(opened)};
    for(const patch of [{deadlineDate:null},{deadlineDate:'2020-02-30'},{noticeDate:'9999-01-01'},{issuerName:' '},{sourceReference:''},{reason:'unexpected'}])
      assert.equal((await f.post(f.F,{...cmd,...patch})).statusCode,400);
    const a=(await f.post(f.F,cmd)).json().event;assert.equal((await f.post(f.F,{...cmd,...fileHead(a)})).statusCode,409);
    const update={...notice,action:'replace_deadline',...fileHead(a),deadlineSha256:a.sha256,reason:'Carrier amended instructions'};
    assert.equal((await f.post(f.F,update)).statusCode,409);
    const race=await Promise.all(['Notice revision 2-A','Notice revision 2-B'].map(sourceReference=>f.post(f.F,{...update,sourceReference})));
    assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);const winner=race.find(r=>r.statusCode===201)!.json().event;
    assert.equal((await f.post(f.F,{...update,...fileHead(winner),sourceReference:'Older edition submitted late'})).statusCode,409);
    const result=(await f.get(f.F)).json();assert.equal(result.filingDeadline.current.event.sha256,winner.sha256);
    assert.equal(result.filingDeadline.history.length,2);assert.equal(result.financialEffect,'none');
  }finally{await f.close();}
});
