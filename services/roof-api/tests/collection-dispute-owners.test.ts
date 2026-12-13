import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {collectionDisputeFixture,savedCollectionEvent} from './helpers/collection-dispute.js';
import {fileHead} from './helpers/depreciation-file.js';

async function fixture(){
  const f=await collectionDisputeFixture();
  try{
    const opening=savedCollectionEvent(await f.post('',f.opening)),path='/'+opening.id;
    const first={action:'assign_followup',...fileHead(opening),ownerName:'Tonya – accounts desk',nextAction:'Call payer on the open roof invoice.',
      evidenceRequest:'Ask for the missing scope page.\nRequest the adjuster’s written reason.',dueDate:'2020-03-01',reason:null};
    return {...f,opening,path,first};
  }catch(error){await f.close();throw error;}
}
test('a dated follow-up identifies the actual owner, next action and evidence request with the original payer, invoice and disputed cents intact',async()=>{
  const f=await fixture();
  try{
    const key=randomUUID(),assigned=savedCollectionEvent(await f.post(f.path,f.first,key));
    let detail=(await f.get(f.path)).json();assert.equal(detail.canAssignFollowup,true);assert.equal(detail.dispute.followups.current.ownerName,f.first.ownerName);
    assert.equal(detail.dispute.followups.current.actor,f.actors.writer!.subject);assert.equal(detail.dispute.followups.current.prior,null);
    assert.equal(detail.dispute.followups.current.evidenceRequest,f.first.evidenceRequest);
    const change={...f.first,...fileHead(assigned),ownerName:'Commercial collections',dueDate:'2020-03-04',reason:'Payer referred the invoice to the commercial desk'};
    const transferred=savedCollectionEvent(await f.post(f.path,change,randomUUID(),'reviewer'));
    const rescheduled=savedCollectionEvent(await f.post(f.path,{...change,...fileHead(transferred),dueDate:'2020-03-08',reason:'The evidence desk requested four more days'}));
    detail=(await f.get(f.path)).json();
    assert.deepEqual(detail.dispute.followups.items.map((entry:Record<string,any>)=>[entry.ownerName,entry.dueDate,entry.prior?.id??null]),
      [[f.first.ownerName,'2020-03-01',null],['Commercial collections','2020-03-04',assigned.id],['Commercial collections','2020-03-08',transferred.id]]);
    assert.equal(detail.dispute.followups.current.event.id,rescheduled.id);
    assert.equal(detail.dispute.invoice.review.sha256,f.verified.sha256);assert.equal(detail.dispute.amountCents,'5000');assert.equal(detail.dispute.payer.payerName,'Payer A');
    const source=(await f.get('/invoices/'+f.record.id)).json().item;assert.deepEqual(source.portionBalances.map((p:Record<string,any>)=>p.disputedCents),['5000','0']);
    assert.deepEqual((await f.post(f.path,f.first,key)).json().event,assigned);
    assert.equal((await f.get(f.path,'reader')).json().canAssignFollowup,false);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).collectionDisputeEvents?.map(r=>r.event.id),[f.opening.id,assigned.id,transferred.id,rescheduled.id]);
  }finally{await f.close();}
});
test('follow-up assignment requires a current open dispute, a valid due date, a named owner and a reason for each actual change',async()=>{
  const f=await fixture();
  try{
    for(const invalid of [{ownerName:''},{nextAction:' '},{evidenceRequest:null},{dueDate:'2020-02-11'},{dueDate:'2025-02-30'},{reason:'First assignment with change reason'}])
      assert.equal((await f.post(f.path,{...f.first,...invalid})).statusCode,400);
    assert.equal((await f.post(f.path,f.first,randomUUID(),'reader')).statusCode,403);
    const ran=await Promise.all([f.post(f.path,f.first),f.post(f.path,{...f.first,ownerName:'Desk B'})]);
    assert.deepEqual(ran.map(r=>r.statusCode).sort(),[201,409]);const winner=savedCollectionEvent(ran.find(r=>r.statusCode===201)!);
    const unchanged={...f.first,...fileHead(winner),ownerName:winner.data.ownerName,reason:'Reopen the same assignment screen'};
    assert.equal((await f.post(f.path,unchanged)).statusCode,409);
    assert.equal((await f.post(f.path,{...unchanged,dueDate:'2020-02-25',reason:null})).statusCode,400);
    const other=savedCollectionEvent(await f.post('',{action:'open',invoiceSourceId:f.record.id,invoiceSha256:f.verified.sha256,payerIndex:1,
      amountCents:'1',disputedDate:'2020-02-12',reason:'Independent homeowner dispute',evidence:f.opening.data.evidence}));
    const closed=savedCollectionEvent(await f.post('/'+other.id,{action:'void',...fileHead(other),reason:'Created in error',sourceReference:'Original correspondence'}));
    assert.equal((await f.post('/'+other.id,{...f.first,...fileHead(closed)})).statusCode,409);
  }finally{await f.close();}
});
