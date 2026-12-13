import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {editRecord} from '../src/commands/receipt.js';
import {worksheetQuestionFixture} from './helpers/worksheet-questions.js';

test('dated evidence resolves only the selected original worksheet question, once, after its source was superseded',async()=>{
  const f=await worksheetQuestionFixture();
  try{
    const {ask,path}=f,first=(await f.post(path,ask)).json().event;
    const another=await f.post(path,{...ask,expectedRevision:first.revision,expectedSha256:first.sha256,
      lineKey:'FLASH',ownerName:'Production',dueDate:'2028-03-03',question:'Locate the wall flashing detail.'});
    assert.equal(another.statusCode,201,another.body);const second=another.json().event;
    const earlier=(await f.get(path)).json(),newSource=await f.reviseSource();await f.reviseWorksheet(newSource.sha256);
    const answer={action:'resolve',expectedRevision:second.revision,expectedSha256:second.sha256,questionId:first.id,
      evidenceDate:f.day,evidenceReference:'Site sketch page 2',answer:'The site sketch marks the garage and main roof.'};
    for(const fields of [{evidenceDate:'9999-12-31'},{evidenceDate:'2023-02-29'},{evidenceReference:''},{evidenceReference:'x'.repeat(201)},
      {answer:'x'.repeat(1001)},{answer:'two\nlines'},{questionId:'not-an-id'}])
      assert.equal((await f.post(path,{...answer,...fields})).statusCode,400);
    assert.equal((await f.post(path,{...answer,questionId:randomUUID()})).statusCode,409);
    assert.equal((await f.post(path,answer,randomUUID(),'offsite')).statusCode,404);
    assert.equal((await f.post(path,answer,randomUUID(),'reader')).statusCode,403);
    const keys=[randomUUID(),randomUUID()],contenders=await Promise.all(keys.map(key=>f.post(path,answer,key,'reviewer')));
    assert.deepEqual(contenders.map(r=>r.statusCode).sort(),[201,409]);const winner=contenders.findIndex(r=>r.statusCode===201);
    const resolution=contenders[winner]!.json().event;
    assert.equal(resolution.action,'resolve');assert.equal(resolution.questionId,first.id);
    assert.deepEqual([resolution.worksheet,resolution.line],[first.worksheet,first.line]);assert.equal(resolution.line.line.contractor.amountCents,'15000');
    assert.equal(resolution.actor,f.reviewer.subject);assert.equal(resolution.evidenceReference,answer.evidenceReference);
    const retry=await f.post(path,answer,keys[winner],'reviewer');assert.equal(retry.statusCode,200,retry.body);assert.deepEqual(retry.json().event,resolution);
    assert.equal((await f.post(path,{...answer,answer:'Changed evidence'},keys[winner],'reviewer')).statusCode,409);
    assert.equal((await f.post(path,{...answer,expectedRevision:resolution.revision,expectedSha256:resolution.sha256})).statusCode,409);
    const all=(await f.get(path,'reader')).json(),open=(await f.get(path+'?status=open','reader')).json(),closed=(await f.get(path+'?status=resolved','reader')).json();
    assert.equal(all.worksheet.revision,2);assert.equal(all.revision,3);assert.equal(closed.openCount,1);
    assert.deepEqual(open.items,[earlier.items[0]]);assert.deepEqual(open.items,all.items.slice(0,1));
    assert.deepEqual(closed.items,all.items.slice(1));const item=closed.items[0];
    assert.deepEqual({...item,status:'open',resolution:null},earlier.items[1]);
    assert.deepEqual(item.resolution,{id:resolution.id,revision:3,sha256:resolution.sha256,evidenceDate:f.day,evidenceReference:answer.evidenceReference,
      answer:answer.answer,resolvedBy:f.reviewer.subject,resolvedAt:resolution.createdAt});
    const manifest=await claimsManifest(f.db.pool,f.writer);
    assert.deepEqual(manifest.worksheetQuestions?.map(entry=>entry.event),[first,second,resolution]);
    await editRecord(f.db.pool,f.writer,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{state:'archived'}});
    assert.equal((await f.post(path,{...answer,questionId:second.id,expectedRevision:resolution.revision,expectedSha256:resolution.sha256})).statusCode,409);
    assert.deepEqual((await f.get(path+'?status=open','reader')).json().items,open.items);
  }finally{await f.close();}
});
