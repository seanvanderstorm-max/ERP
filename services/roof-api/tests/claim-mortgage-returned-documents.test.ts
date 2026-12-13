import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {uploadDocument} from '../src/documents/service.js';
import {caseHead,lenderPacketFixture} from './helpers/lender-packet.js';

test('a rejected document gets distinct corrected proof while the original delivered bytes, unrelated receipt and unfilled request stay visible',async()=>{
  const f=await lenderPacketFixture();
  try{
    const mailed=await f.post(f.C,f.cmd);assert.equal(mailed.statusCode,201,mailed.body);const packet=mailed.json().event;
    const issue={action:'report_document_issue',...caseHead(packet),itemId:f.a.id,requestSha256:f.a.sha256,kind:'rejected',packetId:packet.id,packetSha256:packet.sha256,
      reportedDate:f.today,reason:'Lender rejected the outdated waiver language.',sourceReference:'Lender exception letter 22'};
    for(const changes of [{packetId:null,packetSha256:null},{reportedDate:'1999-01-01'},{reportedDate:'9999-01-01'}])
      assert.equal((await f.post(f.C,{...issue,...changes})).statusCode,400);
    for(const changes of [{itemId:f.extra.id,requestSha256:f.extra.sha256},{packetSha256:f.completeA.sha256},{requestSha256:f.completeB.sha256}])
      assert.equal((await f.post(f.C,{...issue,...changes})).statusCode,409);
    const captured=await f.post(f.C,issue);assert.equal(captured.statusCode,201,captured.body);const notice=captured.json().event;
    const report=(await f.get(f.C)).json(),[waiver,photo,invoice]=report.documentChecklist.items;
    assert.deepEqual([waiver.status,photo.status,invoice.status,report.documentChecklist.openCount],['needs_correction','completed','outstanding',2]);
    assert.equal(waiver.completion,null);assert.deepEqual(waiver.issues[0].originalCompletion.evidence,f.file);assert.equal(waiver.issues[0].packet.sha256,packet.sha256);
    assert.deepEqual(report.packetsWithDocumentIssues,[packet.id]);assert.equal(report.canVoidPacketObservation,false);
    assert.equal((await f.post(f.C,{action:'request_document',...caseHead(notice),documentName:waiver.documentName,ownerName:waiver.ownerName,requestedDate:null,
      dueDate:null,sourceReference:waiver.sourceReference})).statusCode,409);
    const voidCmd={action:'void_packet_observation',...caseHead(notice),packetId:packet.id,packetSha256:packet.sha256,reason:'Remove disputed delivery.',sourceReference:'Office memo'};
    assert.equal((await f.post(f.C,voidCmd)).statusCode,409);
    const cmd={action:'correct_lender_document',...caseHead(notice),itemId:f.a.id,issueId:notice.id,issueSha256:notice.sha256,correctedDate:f.today,
      reason:'Customer executed the new waiver form.',evidence:{kind:'external_reference',reference:'Different index for the same bytes',sha256:f.file.sha256}};
    assert.equal((await f.post(f.C,cmd)).statusCode,409);assert.equal((await f.post(f.C,{...cmd,itemId:f.b.id})).statusCode,409);
    const up=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'replacement-waiver.pdf',mediaType:'application/pdf',
      bytes:Buffer.from('%PDF-1.4\nNew signed waiver language\n%%EOF\n')},{scanner:{name:'fixture-clean',scan:async()=>'clean' as const}})).result;
    const evidence={kind:'job_document',documentId:up.document.id,versionId:up.version.id,sha256:up.version.sha256};
    const key=randomUUID(),correct=await f.post(f.C,{...cmd,evidence},key);assert.equal(correct.statusCode,201,correct.body);const correction=correct.json().event;
    const revised=(await f.get(f.C)).json();assert.equal(revised.documentChecklist.openCount,1);assert.equal(revised.packets.count,1);
    assert.deepEqual(revised.documentChecklist.items[1],photo);assert.deepEqual(revised.documentChecklist.items[2],invoice);
    assert.equal(revised.documentChecklist.items[0].issues[0].status,'corrected');assert.equal(revised.documentChecklist.items[0].completion.event.sha256,correction.sha256);
    assert.deepEqual(revised.packets.items[0].documents[1].evidence,f.file);assert.deepEqual(revised.documentChecklist.items[0].completion.evidence,evidence);
    assert.equal((await f.post(f.C,{...f.cmd,...caseHead(correction),deliveryReference:'Retry old source'})).statusCode,409);
    const sent=await f.post(f.C,{...f.cmd,...caseHead(correction),deliveryReference:'Corrected waiver delivery',documents:[{itemId:f.a.id,completionSha256:correction.sha256}]});
    assert.equal(sent.statusCode,201,sent.body);const handoff=(await f.get('/handoff')).json().report.mortgageCases[0];
    assert.deepEqual(handoff.case.packets.items[1].documents[0].evidence,evidence);assert.deepEqual(handoff.case.packets.items[0].documents[1].evidence,f.file);
    assert.deepEqual((await f.post(f.C,{...cmd,evidence},key)).json().event,correction);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).mortgageCaseEvents?.slice(-3).map(v=>v.event.id),[notice.id,correction.id,sent.json().event.id]);
  }finally{await f.close();}
});
test('a missing notice can identify an omitted attachment or a request before any delivery; resupplying missing evidence need not alter its bytes',async()=>{
  const f=await lenderPacketFixture();
  try{
    const partial=await f.post(f.C,{...f.cmd,documents:[{itemId:f.a.id,completionSha256:f.completeA.sha256}]});
    assert.equal(partial.statusCode,201,partial.body);const sent=partial.json().event;
    const first={action:'report_document_issue',...caseHead(sent),itemId:f.b.id,requestSha256:f.b.sha256,kind:'missing',packetId:sent.id,packetSha256:sent.sha256,
      reportedDate:f.today,reason:'Photo was absent from the envelope.',sourceReference:'Email from lender'};
    assert.equal((await f.post(f.C,{...first,kind:'rejected'})).statusCode,409);
    const race=await Promise.all([f.post(f.C,first),f.post(f.C,first)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);const issue=race.find(r=>r.statusCode===201)!.json().event;
    const second=await f.post(f.C,{...first,...caseHead(issue),itemId:f.extra.id,requestSha256:f.extra.sha256,packetId:null,packetSha256:null,sourceReference:'Second lender notice'});
    assert.equal(second.statusCode,201,second.body);const missing=second.json().event;assert.equal(missing.data.originalCompletion,null);assert.equal(missing.data.packet,null);
    const resolved=await f.post(f.C,{action:'correct_lender_document',...caseHead(missing),itemId:f.b.id,issueId:issue.id,issueSha256:issue.sha256,
      correctedDate:f.today,reason:'Supplied the photo missing from the prior envelope.',evidence:f.proof});assert.equal(resolved.statusCode,201,resolved.body);
    const after=(await f.get(f.C)).json();assert.equal(after.packets.count,1);assert.equal(after.documentChecklist.openCount,1);
    assert.deepEqual(after.documentChecklist.items.map((v:Record<string,any>)=>v.status),['completed','completed','needs_correction']);
    assert.equal(after.documentChecklist.items[2].issues[0].notice.sha256,missing.sha256);
  }finally{await f.close();}
});
