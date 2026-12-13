import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {fileHead} from './helpers/depreciation-file.js';
import {depreciationFilingFixture} from './helpers/depreciation-filing.js';

test('actual filing receipts can identify an earlier accepted edition after a correction, keep both actual carrier references, and report the current edition once',async()=>{
  const f=await depreciationFilingFixture();
  try{
    const initial=(await f.get(f.F)).json();assert.deepEqual(initial.filings,{items:[],current:null});assert.equal(initial.canRecordFiling,true);assert.equal(initial.canVoidFiling,false);
    assert.equal(initial.filingCandidates[0].review.sha256,f.accepted.sha256);
    const revised=await f.post(f.F,{...f.packet,...fileHead(f.accepted),priorPacketSha256:f.edition.sha256,reason:'Requested amount corrected',requests:[{...f.packet.requests[0]!,amountCents:'18000'}]});
    assert.equal(revised.statusCode,201,revised.body);const second=revised.json().event;
    const wrong=await f.post(f.F,{...f.filing,...fileHead(second),packetSha256:second.sha256,packetVersion:2});assert.equal(wrong.statusCode,409);
    const key=randomUUID(),cmd={...f.filing,...fileHead(second)},r=await f.post(f.F,cmd,key);assert.equal(r.statusCode,201,r.body);const old=r.json().event;
    assert.equal(old.data.filingId,old.id);assert.equal(old.data.packet.sha256,f.edition.sha256);assert.equal(old.data.review.sha256,f.accepted.sha256);
    const observed=(await f.get(f.F)).json();assert.equal(observed.filings.current.totalRequestedCents,'25000');assert.equal(observed.filingCandidates.length,0);
    assert.equal(observed.canRecordFiling,false);assert.equal(observed.canVoidFiling,true);assert.equal((await f.post(f.F,{...cmd,...fileHead(old)})).statusCode,409);
    const review=await f.review(old,second);assert.equal(review.statusCode,201,review.body);const accepted=review.json().event;
    const newReceipt={...f.filing,...fileHead(accepted),packetVersion:2,packetSha256:second.sha256,reviewSha256:accepted.sha256,carrierReference:'CAR-DEP-1160 amendment',
      channel:'mail',recipientName:'Property claims desk',evidence:{kind:'external_reference',reference:'Certified delivery 12235',sha256:null}};
    const filed=await f.post(f.F,newReceipt);assert.equal(filed.statusCode,201,filed.body);const latest=filed.json().event;
    const history=(await f.get(f.F)).json().filings;assert.deepEqual(history.items.map((v:Record<string,any>)=>v.carrierReference),[cmd.carrierReference,newReceipt.carrierReference]);
    assert.equal(history.current.totalRequestedCents,'18000');assert.equal(history.current.packet.sha256,second.sha256);
    const authoritative=(await f.get(f.F+'/packets/'+history.items[0].packetVersion)).json().packet;assert.equal(authoritative.event.sha256,old.data.packet.sha256);
    assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.filings,history);
    const voidCmd={action:'void_filing_receipt',...fileHead(latest),filingId:latest.id,filingSha256:latest.sha256,reason:'Carrier confirmed second receipt was entered against the wrong claim',sourceReference:'Carrier correction 189'};
    const corrected=await f.post(f.F,voidCmd);assert.equal(corrected.statusCode,201,corrected.body);const after=(await f.get(f.F)).json();
    assert.equal(after.filings.current.event.sha256,old.sha256);assert.equal(after.filingCandidates[0].packet.sha256,second.sha256);
    assert.equal(after.filings.items[1].voided.event.sha256,corrected.json().event.sha256);
    assert.deepEqual((await f.post(f.F,cmd,key)).json().event,old);const manifest=await collectionObservationsManifest(f.db.pool,f.writer);
    assert.deepEqual(manifest.depreciationFileEvents?.filter(v=>['record_filing','void_filing_receipt'].includes(v.event.action)).map(v=>v.event.id),[old.id,latest.id,corrected.json().event.id]);
  }finally{await f.close();}
});
test('filing observation verifies a dated carrier receipt, separate private-document permission and actual reviewed packet before one concurrent submission wins',async()=>{
  const f=await depreciationFilingFixture(),limited=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')})});
  try{
    for(const bad of [{filedDate:'2000-01-01'},{filedDate:'9999-01-01'},{channel:'fax_guess'},{carrierReference:''},{evidence:{kind:'external_reference',reference:''}}])
      assert.equal((await f.post(f.F,{...f.filing,...bad})).statusCode,400);
    assert.equal((await f.post(f.F,{...f.filing,reviewSha256:f.edition.sha256})).statusCode,409);
    assert.equal((await f.post(f.F,f.filing,randomUUID(),'reader')).statusCode,403);assert.equal((await f.get(f.F,'reader')).json().canRecordFiling,false);
    const proof=await f.file(f.job.id,'carrier-receipt.pdf'),cmd={...f.filing,evidence:proof};
    assert.equal((await limited.inject({method:'POST',url:f.url+f.F,headers:{authorization:'staff','idempotency-key':randomUUID()},payload:cmd})).statusCode,403);
    assert.equal((await f.post(f.F,{...cmd,evidence:{...proof,sha256:'a'.repeat(64)}})).statusCode,409);
    const race=await Promise.all([f.post(f.F,cmd),f.post(f.F,cmd)]);assert.deepEqual(race.map(v=>v.statusCode).sort(),[201,409]);
    const winner=race.find(v=>v.statusCode===201)!.json().event,rows=await withScope(f.db.pool,f.writer,async c=>(await c.query(
      'SELECT document_version_id FROM roof_ops.claim_depreciation_event WHERE id=$1',[winner.id])).rows,true);
    assert.equal(rows[0].document_version_id,proof.versionId);assert.deepEqual((await f.get(f.F)).json().filings.current.evidence,proof);
  }finally{await limited.close();await f.close();}
});
