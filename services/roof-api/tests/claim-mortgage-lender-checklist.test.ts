import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {checklistView} from '../src/claim-collections/mortgage-checklist.js';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {uploadDocument} from '../src/documents/service.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';

const head=(v:Record<string,any>)=>({expectedRevision:v.revision,expectedSha256:v.sha256});
const days=(day:string,n:number)=>new Date(Date.parse(day+'T12:00:00Z')+n*86_400_000).toISOString().slice(0,10);
test('overdue, due-today, undated and completed lender documents keep independent owners, evidence and reviewed revisions',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const opening=(await f.post(f.C,f.command(f.check))).json().event,initial=(await f.get(f.C)).json(),today=initial.documentChecklist.asOfDate;
    assert.equal(initial.documentChecklist.timeZone,'America/Chicago');assert.equal(initial.canManageChecklist,true);assert.equal((await f.get(f.C,'reader')).json().canManageChecklist,false);
    const req={action:'request_document',...head(opening),documentName:'Completion certificate',ownerName:'Project office',requestedDate:days(today,-5),dueDate:days(today,-1),sourceReference:'Lender checklist page 2'};
    for(const invalid of [{requestedDate:days(today,1)},{dueDate:days(today,-6)},{sourceReference:''},{ownerName:' '}])assert.equal((await f.post(f.C,{...req,...invalid})).statusCode,400);
    const key=randomUUID(),one=await f.post(f.C,req,key);assert.equal(one.statusCode,201,one.body);const a=one.json().event;
    assert.equal((await f.post(f.C,{...req,...head(a),documentName:'COMPLETION  CERTIFICATE'})).statusCode,409);
    const two=await f.post(f.C,{...req,...head(a),documentName:'Roof photographs',ownerName:'Field crew',dueDate:days(today,-2)});assert.equal(two.statusCode,201,two.body);const b=two.json().event;
    const three=await f.post(f.C,{...req,...head(b),documentName:'Tax form',ownerName:'Accounting',dueDate:today});assert.equal(three.statusCode,201,three.body);const third=three.json().event;
    const four=await f.post(f.C,{...req,...head(third),documentName:'Final waiver',ownerName:'Supplier',requestedDate:null,dueDate:null});assert.equal(four.statusCode,201,four.body);const last=four.json().event;
    const complete={action:'complete_document',...head(last),itemId:b.data.itemId,requestSha256:b.sha256,completedDate:today,evidence:{kind:'external_reference',reference:'Photograph archive V3',sha256:'e'.repeat(64)}};
    assert.equal((await f.post(f.C,{...complete,completedDate:days(today,-7)})).statusCode,400);assert.equal((await f.post(f.C,{...complete,requestSha256:a.sha256})).statusCode,409);
    const submitted=await f.post(f.C,complete);assert.equal(submitted.statusCode,201,submitted.body);const done=submitted.json().event;
    const view=(await f.get(f.C)).json(),checklist=view.documentChecklist;assert.deepEqual(view.case.documentChecklist,checklist);
    assert.deepEqual([checklist.openCount,checklist.completedCount,checklist.overdueCount],[3,1,1]);
    assert.deepEqual(checklist.items.map((v:Record<string,any>)=>[v.documentName,v.ownerName,v.status,v.overdue]),
      [['Completion certificate','Project office','outstanding',true],['Roof photographs','Field crew','completed',false],['Tax form','Accounting','outstanding',false],['Final waiver','Supplier','outstanding',false]]);
    assert.deepEqual(checklist.items[1].completion.evidence,complete.evidence);assert.equal(checklist.items[1].completion.event.sha256,done.sha256);
    const amend={action:'revise_document_request',...head(done),itemId:a.data.itemId,requestSha256:a.sha256,ownerName:'Production manager',dueDate:days(today,3),
      reason:'Lender extended the deadline.',sourceReference:'Extension letter 83'};
    const race=await Promise.all([f.post(f.C,amend),f.post(f.C,amend)]);assert.deepEqual(race.map(v=>v.statusCode).sort(),[201,409]);const change=race.find(v=>v.statusCode===201)!.json().event;
    const after=(await f.get(f.C)).json().documentChecklist,item=after.items[0];assert.equal(after.overdueCount,0);assert.equal(item.originalRequest.sha256,a.sha256);assert.equal(item.request.sha256,change.sha256);
    assert.equal(item.sourceReference,req.sourceReference);assert.equal(item.latestRevision.sourceReference,amend.sourceReference);
    assert.equal((await f.post(f.C,{...complete,...head(change),itemId:a.data.itemId,requestSha256:a.sha256})).statusCode,409);assert.deepEqual((await f.post(f.C,req,key)).json().event,a);
    assert.deepEqual((await f.get('/handoff')).json().report.mortgageCases[0].case.documentChecklist,after);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).mortgageCaseEvents?.map(r=>r.event.id),[opening.id,a.id,b.id,third.id,last.id,done.id,change.id]);
  }finally{await f.close();}
});
test('a document received for the checklist pins the clean job version; date-only deadlines change on the office midnight boundary',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const o=(await f.post(f.C,f.command(f.check))).json().event;
    const q=await f.post(f.C,{action:'request_document',...head(o),documentName:'W-9',ownerName:'Controller',requestedDate:null,dueDate:null,sourceReference:'Lender email W9'});assert.equal(q.statusCode,201,q.body);
    const item=q.json().event,today=(await f.get(f.C)).json().documentChecklist.asOfDate;
    const upload=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'lender-document.pdf',mediaType:'application/pdf',
      bytes:Buffer.from('%PDF-1.4\nSynthetic lender document\n%%EOF\n')},{scanner:{name:'synthetic-clean',scan:async()=>'clean' as const}})).result;
    const evidence={kind:'job_document',documentId:upload.document.id,versionId:upload.version.id,sha256:upload.version.sha256};
    const complete={action:'complete_document',...head(item),itemId:item.data.itemId,requestSha256:item.sha256,completedDate:today,evidence};
    assert.equal((await f.post(f.C,{...complete,evidence:{...evidence,versionId:randomUUID()}})).statusCode,409);
    assert.equal((await f.post(f.C,complete,randomUUID(),'reader')).statusCode,403);
    const saved=await f.post(f.C,complete);assert.equal(saved.statusCode,201,saved.body);
    const after=(await f.get(f.C)).json().documentChecklist;assert.equal(after.openCount,0);assert.equal(after.completedCount,1);assert.deepEqual(after.items[0].completion.evidence,evidence);
    const sample={documentChecklist:{items:[{status:'outstanding',dueDate:'2026-07-20'}]}};
    assert.equal(checklistView(sample,'2026-07-21T04:59:59Z').overdueCount,0);assert.equal(checklistView(sample,'2026-07-21T05:00:00Z').overdueCount,1);
  }finally{await f.close();}
});
