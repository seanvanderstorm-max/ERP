import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {worksheetQuestionFixture} from './helpers/worksheet-questions.js';

test('questions keep the assignee, due date and exact retained worksheet line across source revisions',async()=>{
  const f=await worksheetQuestionFixture();
  try{
    const {path,ask,w}=f,empty=(await f.get(path,'reader')).json();
    assert.equal(empty.openCount,0);assert.equal(empty.worksheet.sha256,w.sha256);
    assert.deepEqual(empty.lineCandidates.map((row:{key:string})=>row.key),['FIELD','FLASH']);
    assert.equal((await claimsManifest(f.db.pool,f.writer)).worksheetQuestions,undefined);
    for(const fields of [{ownerName:'   '},{ownerName:'x'.repeat(161)},{question:'one\ntwo'},{dueDate:'2027-02-29'},{dueDate:'2026-13-01'}])
      assert.equal((await f.post(path,{...ask,...fields})).statusCode,400);
    assert.equal((await f.post(path,{...ask,lineKey:'UNLISTED'})).statusCode,409);
    assert.equal((await f.post(path,{...ask,worksheetSha256:'a'.repeat(64)})).statusCode,409);
    assert.equal((await f.get(path,'offsite')).statusCode,404);
    assert.equal((await f.post(path,ask,randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),created=await f.post(path,{...ask,ownerName:'  Austin desk  '},key);
    assert.equal(created.statusCode,201,created.body);const first=created.json().event;
    assert.deepEqual(first.line,empty.lineCandidates[0]);assert.equal(first.ownerName,'Austin desk');
    const retry=await f.post(path,ask,key);assert.equal(retry.statusCode,200,retry.body);assert.deepEqual(retry.json().event,first);
    assert.equal((await f.post(path,{...ask,question:'Another question?'},key)).statusCode,409);
    const secondCmd={...ask,expectedRevision:1,expectedSha256:first.sha256,lineKey:'FLASH',ownerName:'Estimator on duty',dueDate:'2028-03-02'};
    const concurrent=await Promise.all([f.post(path,secondCmd),f.post(path,{...secondCmd,question:'Is step flashing drawn?'},randomUUID(),'reviewer')]);
    assert.deepEqual(concurrent.map(v=>v.statusCode).sort(),[201,409]);
    const second=concurrent.find(v=>v.statusCode===201)!.json().event;
    const before=(await f.get(path+'?status=open','reader')).json(),older=before.items[1];
    assert.equal(before.openCount,2);assert.equal(older.askedBy,f.writer.subject);assert.equal(older.ownerName,'Austin desk');
    assert.deepEqual([older.worksheet,older.line,older.dueDate,older.resolution],[empty.worksheet,empty.lineCandidates[0],ask.dueDate,null]);
    assert.deepEqual((await f.get(path+'?status=resolved')).json().items,[]);
    const newSource=await f.reviseSource(),stale=(await f.get(path)).json();
    assert.equal(stale.superseded,true);assert.deepEqual(stale.lineCandidates,[]);assert.deepEqual(stale.items,before.items);
    assert.equal((await f.post(path,{...ask,expectedRevision:2,expectedSha256:second.sha256})).statusCode,409);
    const restored=await f.reviseWorksheet(newSource.sha256),current=(await f.get(path)).json();
    assert.equal(current.worksheet.sha256,restored.sha256);assert.equal(current.superseded,false);
    assert.equal(current.lineCandidates[0].line.contractor.amountCents,'18000');
    assert.equal(current.items[1].line.line.contractor.amountCents,'15000');assert.deepEqual(current.items,before.items);
    const manifest=await claimsManifest(f.db.pool,f.writer);assert.deepEqual(manifest.worksheetQuestions?.map(v=>v.event.sha256),[first.sha256,second.sha256]);
    let last=second;
    for(let i=0;i<24;i++){
      const result=await f.post(path,{...ask,expectedRevision:last.revision,expectedSha256:last.sha256,
        worksheetRevision:restored.revision,worksheetSha256:restored.sha256,question:'Check plan annotation '+(i+1)});
      assert.equal(result.statusCode,201,result.body);last=result.json().event;
    }
    const page=(await f.get(path)).json();assert.equal(page.items.length,25);assert.equal(page.openCount,26);
    assert.equal(page.nextBeforeRevision,2);
    const tail=(await f.get(path+'?beforeRevision='+page.nextBeforeRevision)).json();
    assert.deepEqual(tail.items,[older]);assert.equal(tail.nextBeforeRevision,null);assert.equal(tail.openCount,26);
  }finally{await f.close();}
});
