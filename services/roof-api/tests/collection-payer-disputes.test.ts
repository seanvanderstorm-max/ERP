import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {provisionMembership} from '../scripts/provision-identity.js';
import {billingCommand} from '../src/billing/service.js';
import type {RequestContext} from '../src/auth/context.js';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {calendarDay} from '../src/supplements/package-submissions.js';
import {billingFixture} from './helpers/billing-fixture.js';
import {setupDatabase} from './helpers/database.js';
import {collectionDisputeFixture,payerObservation,reviewInvoice,savedCollectionEvent,sourceEvidence} from './helpers/collection-dispute.js';
import {fileHead} from './helpers/depreciation-file.js';

test('a wholly unpaid manual job with no claim can dispute a single payer without affecting other payers, unassigned amounts, or the books',async()=>{
  const f=await collectionDisputeFixture();
  try{
    const census=await withScope(f.db.pool,f.writer,c=>c.query("SELECT (SELECT count(*) FROM roof_ops.insurance_claim WHERE job_id=$1)::int AS claims,(SELECT count(*) FROM roof_ops.cash_record)::int AS cash",[f.job.id]),true);
    assert.deepEqual(census.rows[0],{claims:0,cash:0});assert.ok(!f.actors.writer!.grants.includes('claims:read'));
    const source='/invoices/'+f.record.id,s1=(await f.get(source)).json().item;
    assert.equal(s1.unassignedCents,'2000');assert.equal(s1.status,'verified');assert.equal(s1.record.sourceStatus,'externally_recorded');
    assert.equal((await f.post('',{...f.opening,invoiceSha256:f.record.sha256})).statusCode,409);
    const key=randomUUID(),d=savedCollectionEvent(await f.post('',f.opening,key));
    assert.deepEqual((await f.post('',f.opening,key)).json().event,d);
    assert.equal((await f.post('',{...f.opening,amountCents:'1'},key)).statusCode,409);
    assert.deepEqual([d.data.invoice.review.id,d.data.invoice.sourceId,d.data.invoice.invoiceReference,d.data.amountCents,d.data.payer.payerName],[f.verified.id,f.record.id,'INV-46','5000','Payer A']);
    const summary=async()=>(await f.get(source)).json().item.portionBalances.map((p:Record<string,any>)=>[p.payerName,p.outstandingCents,p.disputedCents,p.availableCents]);
    assert.deepEqual(await summary(),[['Payer A','8000','5000','3000'],['Payer B','8000','0','8000']]);
    assert.equal((await f.post(source,reviewInvoice(f.verified,'void'))).statusCode,409);
    const contenders=await Promise.all([f.post('',{...f.opening,amountCents:'3000'}),f.post('',{...f.opening,amountCents:'2500'})]);
    assert.deepEqual(contenders.map(r=>r.statusCode).sort(),[201,409]);const next=savedCollectionEvent(contenders.find(r=>r.statusCode===201)!);
    const other=savedCollectionEvent(await f.post('',{...f.opening,payerIndex:1,amountCents:'8000'}));
    assert.notEqual(other.data.payer.payerName,d.data.payer.payerName);assert.equal(other.data.invoice.review.sha256,d.data.invoice.review.sha256);
    const undo={action:'void',...fileHead(d),reason:'Original opening recorded twice',sourceReference:'Payer confirmed mistaken duplicate'};
    const v=savedCollectionEvent(await f.post('/'+d.id,undo));assert.equal(v.financialEffect,'none');
    assert.deepEqual(await summary(),[['Payer A','8000',next.data.amountCents,String(8000n-BigInt(next.data.amountCents))],['Payer B','8000','8000','0']]);
    const detail=(await f.get('/'+d.id)).json();assert.equal(detail.canVoid,false);assert.equal(detail.dispute.status,'voided');assert.equal(detail.events[0].data.invoice.sourceId,f.record.id);
    const first=(await f.get('?limit=1')).json(),second=(await f.get('?limit=1&afterId='+first.nextAfterId)).json();assert.notEqual(first.items[0].disputeId,second.items[0].disputeId);
    const manifest=await collectionObservationsManifest(f.db.pool,f.writer);assert.equal(manifest.collectionInvoicePayerEvents?.length,2);assert.equal(manifest.collectionDisputeEvents?.length,4);
    const stored=await withScope(f.db.pool,f.writer,c=>c.query('SELECT DISTINCT invoice_review_id,invoice_review_sha256 FROM roof_ops.collection_dispute_event'),true);
    assert.deepEqual(stored.rows,[{invoice_review_id:f.verified.id,invoice_review_sha256:f.verified.sha256}]);
  }finally{await f.close();}
});

test('an unpaid native invoice pins its accepted version before opening, shows a later correction and reproduces the original payer dispute',async()=>{
  const db=await setupDatabase();
  try{
    const previousBusinessDay=calendarDay(new Date(Date.now()-86400000).toISOString(),'America/Chicago');
    const f=await billingFixture(db,previousBusinessDay),basis=await f.prepareBilling(),raw=(await f.createBilling('invoice',f.invoiceData(basis,'Unpaid-native-22','20000','1000'),'invoice-before-receipt')).result.record;
    const version=(await f.acceptBilling(raw.id)).result.versionId;
    const actors:Record<string,RequestContext>={};
    for(const name of ['writer','reviewer']){
      const grants=['jobs:read','billing:read','claim-collections:read','claim-collections:write'],branchIds=[f.job.branchId];
      const member=await provisionMembership(db.owner,{issuer:'https://invoice-source.example.test',subject:name,tenantId:f.writer.tenantId,entityId:f.writer.entityId,
        branchIds,grants,operator:'fixture',reason:'Verify the accepted native invoice on an uninsured job'});
      actors[name]={...f.writer,subject:member.id,grants,branchIds};
    }
    const app=createApp({pool:db.pool,authenticate:async key=>actors[key??'writer']!});
    try{
      const D='/v1/jobs/'+f.job.id+'/collection-disputes',get=(path:string)=>app.inject({url:D+path,headers:{authorization:'writer'}}),
        post=(path:string,payload:object,actor='writer')=>app.inject({method:'POST',url:D+path,payload,headers:{authorization:actor,'idempotency-key':randomUUID()}});
      const chosen=(await get('/invoices/native')).json().items[0];assert.equal(chosen.source.invoiceVersionId,version);
      const s=savedCollectionEvent(await post('/invoices',{...payerObservation,balanceAsOf:f.day,source:chosen.source})),verified=savedCollectionEvent(await post('/invoices/'+s.id,reviewInvoice(s),'reviewer'));
      const opening={action:'open',invoiceSourceId:s.id,invoiceSha256:verified.sha256,payerIndex:1,amountCents:'1500',disputedDate:f.day,reason:'Disputed original invoice entry',evidence:sourceEvidence};
      const d=savedCollectionEvent(await post('',opening));
      assert.equal(d.data.invoice.sourceStatus,'accepted_preparation');assert.deepEqual(d.data.invoice.source,chosen.source);
      const P='/v1/jobs/'+f.job.id+'/collection-promises',postPromise=(suffix:string,payload:object)=>app.inject({method:'POST',url:P+suffix,payload,headers:{authorization:'writer','idempotency-key':randomUUID()}});
      const terms={promisedBy:'Homeowner',promiseDate:f.day,expectedDate:f.day,promisedCents:'2000',sourceKind:'conversation',sourceReference:'Recorded call',evidence:null};
      const promise=savedCollectionEvent(await postPromise('',{action:'record',invoiceSourceId:s.id,invoiceSha256:verified.sha256,payerIndex:1,disputeId:null,...terms}));
      await billingCommand(db.pool,f.writer,'revise',{reason:'Correct an actual invoice wording error'},'correct-native-invoice',raw.id,3);
      assert.deepEqual((await get('/invoices/native')).json().items,[]);
      const item=(await get('/invoices/'+s.id)).json().item;assert.equal(item.sourceCurrent,false);
      assert.deepEqual(item.portionBalances.map((p:Record<string,any>)=>[p.disputedCents,p.availableCents]),[['0','0'],['1500','0']]);
      assert.equal((await post('',opening)).statusCode,409);assert.equal((await get('/'+d.id)).json().dispute.invoice.source.invoiceVersionId,version);
      const cap=(await app.inject({url:P+'/'+promise.id,headers:{authorization:'writer'}})).json().revisionCapacity;
      assert.deepEqual([cap.sourceCurrent,cap.payerMaximumCents,cap.maximumCents],[false,'8000','2000']);
      const revise={action:'revise',...fileHead(promise),...terms,reason:'Payer changed original commitment'};
      assert.equal((await postPromise('/'+promise.id,{...revise,promisedCents:'2001'})).statusCode,409);
      assert.equal(savedCollectionEvent(await postPromise('/'+promise.id,{...revise,promisedCents:'1500'})).data.terms.promisedCents,'1500');
    }finally{await app.close();}
  }finally{await db.close();}
});

test('independent invoice review checks exact payer evidence, branch grants, conflicting references and retained job identity',async()=>{
  const f=await collectionDisputeFixture();
  try{
    for(const payload of [
      {...payerObservation,balanceAsOf:'2019-01-01'},
      {...payerObservation,portions:[{...payerObservation.portions[0]!,assignedCents:'30000'}]},
      {...payerObservation,portions:[{...payerObservation.portions[0]!,outstandingCents:'10001'}]},
      {...payerObservation,portions:[payerObservation.portions[1]!,{...payerObservation.portions[1]!,payerName:' pAYeR B '}]}
    ])assert.equal((await f.post('/invoices',payload)).statusCode,400);
    assert.equal((await f.post('',{...f.opening,amountCents:'8001'})).statusCode,409);
    assert.equal((await f.post('',{...f.opening,disputedDate:'2010-01-01'})).statusCode,400);
    assert.equal((await f.post('',f.opening,randomUUID(),'reader')).statusCode,403);assert.equal((await f.get('','reader')).json().canOpen,false);
    assert.ok([403,404].includes((await f.get('','offsite')).statusCode));
    const competing=savedCollectionEvent(await f.post('/invoices',{...payerObservation,source:{...payerObservation.source,invoiceReference:' inv-46 '},evidence:sourceEvidence}));
    const path='/invoices/'+competing.id,pending=(await f.get(path)).json().item;
    assert.deepEqual(pending.portionBalances.map((p:Record<string,any>)=>p.availableCents),['0','0']);
    assert.equal((await f.post(path,reviewInvoice(competing))).statusCode,409);
    assert.equal((await f.post(path,reviewInvoice(competing),randomUUID(),'reviewer')).statusCode,409);
    const returned=savedCollectionEvent(await f.post(path,reviewInvoice(competing,'return'),randomUUID(),'reviewer'));assert.equal(returned.action,'return');
    assert.equal((await f.get(path)).json().item.status,'returned');
    await assert.rejects(editRecord(f.db.pool,f.writer,{kind:'jobs',id:f.job.id,expectedRevision:f.job.revision,payload:{branchId:f.actors.offsite!.branchIds[0]}}),{status:409});
    const missing=(await f.app.inject({url:'/v1/jobs/'+f.claim.jobId+'/collection-disputes/invoices/'+f.record.id,headers:{authorization:'writer'}}));assert.equal(missing.statusCode,404);
    const old=savedCollectionEvent(await f.post('/invoices/'+f.record.id,reviewInvoice(f.verified,'void')));
    assert.equal(old.action,'void');assert.equal((await f.post('',f.opening)).statusCode,409);
    const fresh=savedCollectionEvent(await f.post('/invoices',{...payerObservation,sourceReference:'Corrected payer report'}));
    const verified=savedCollectionEvent(await f.post('/invoices/'+fresh.id,reviewInvoice(fresh),randomUUID(),'reviewer'));assert.notEqual(verified.id,f.verified.id);
  }finally{await f.close();}
});
