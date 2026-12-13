import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApprovedRelease} from './helpers/claim-approved-release.js';
import {savedCollectionEvent as saved,sourceEvidence as evidence} from './helpers/collection-dispute.js';
import {fileHead} from './helpers/depreciation-file.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';
type V=Record<string,any>;
type Fixture=Awaited<ReturnType<typeof manualClaimFixture>>;
const queue=(f:Fixture,q='',who='writer')=>f.app.inject({url:'/v1/collections/controller-exceptions?branchId='+f.job.branchId+q,headers:{authorization:who}});
test('stopped and independently returned checks stay distinguishable; exact held releases can be reconciled after full release without recreating money',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const before=await f.get(f.C);assert.equal(before.json().canOpenForReconciliation,false);
    assert.equal((await f.post(f.C,{...f.command(f.check),purpose:'reconcile_prior_release'})).statusCode,409);
    const release=saved(await f.release(f.check,'Released in full','12000')),start=(await f.get(f.C)).json();
    assert.equal(start.canOpen,false);assert.equal(start.canOpenForReconciliation,true);assert.equal((await f.get(f.C,'reader')).json().canOpenForReconciliation,false);
    assert.equal((await f.post(f.C,f.command(release))).statusCode,409);
    let listed=(await queue(f)).json();assert.deepEqual(listed.items.map((r:V)=>[r.kind,r.recordId,r.source.sha256,r.amountCents,r.apiPath]),[
      ['unmatched_draw_release',f.check.id,release.sha256,'12000',f.url+f.C]]);
    const cmd={...f.command(release),purpose:'reconcile_prior_release'},key=randomUUID(),opened=saved(await f.post(f.C,cmd,key));
    assert.equal(opened.data.purpose,cmd.purpose);assert.deepEqual((await f.post(f.C,cmd,key)).json().event,opened);assert.equal((await f.get(f.C)).json().case.purpose,cmd.purpose);
    const terms=saved(await f.post(f.C,{action:'record_draw_terms',...fileHead(opened),drawReference:'Roof draw',lenderName:'Lender',conditions:'Final inspection',maximumCents:'12000',
      termsDate:f.day,sourceReference:'Final draw notice'}));
    const matched=saved(await f.post(f.C,{action:'match_draw_release',...fileHead(terms),drawId:terms.id,termsSha256:terms.sha256,releaseRevision:release.revision,
      releaseSha256:release.sha256,amountCents:'8500',kind:'partial',sourceReference:'Lender statement'}));
    assert.equal((await queue(f,'&kind=unmatched_draw_release')).json().items[0].amountCents,'3500');
    const check=saved(await f.post(f.H,{...f.register,checkReference:'Controller hold 2',faceCents:'7700'})),C=f.H+'/'+check.id+'/mortgage-case',op=saved(await f.post(C,f.command(check)));
    const stop=saved(await f.post(C,{action:'record_check_stop',...fileHead(op),checkRevision:check.revision,checkSha256:check.sha256,stopDate:f.day,
      reason:'Written stop from issuer',evidence}));
    const returned=saved(await f.post(f.H+'/'+check.id+'/returns',{action:'record_return',expectedRevision:0,expectedSha256:null,checkRevision:check.revision,
      checkSha256:check.sha256,returnDate:f.day,returnedBy:'Bank operations',reason:'Instrument returned unpaid',sourceReference:'Bank advice R-19',evidence}));
    const all=await queue(f);assert.equal(all.statusCode,200,all.body);listed=all.json();
    assert.deepEqual(listed.items.map((r:V)=>[r.kind,r.actionId,r.amountCents]),[['returned_check',returned.id,'7700'],['stopped_check',stop.id,'7700'],['unmatched_draw_release',release.id,'3500']]);
    assert.equal(listed.financialEffect,'none');assert.ok(!Object.hasOwn(listed,'totalCents'));
    const row1=(await queue(f,'&limit=1')).json(),row2=(await queue(f,'&limit=1&after='+row1.nextCursor)).json(),row3=(await queue(f,'&limit=1&after='+row2.nextCursor)).json();
    assert.deepEqual([...row1.items,...row2.items,...row3.items],listed.items);assert.equal(row3.nextCursor,null);
    assert.equal((await queue(f,'&kind=returned_check&after='+row1.nextCursor)).statusCode,400);
    assert.equal((await queue(f,'','offsite')).statusCode,403);
    for(const r of listed.items)assert.equal((await f.app.inject({url:r.apiPath,headers:{authorization:'writer'}})).statusCode,200);
    saved(await f.post(f.H+'/'+check.id+'/returns',{action:'void_return',...fileHead(returned),returnSha256:returned.sha256,
      reason:'Bank identified another instrument',sourceReference:'Corrected bank advice',evidence}));
    assert.deepEqual((await queue(f,'&kind=returned_check')).json().items,[]);assert.equal((await queue(f,'&kind=stopped_check')).json().items.length,1);
    saved(await f.post(f.C,{action:'void_draw_match',...fileHead(matched),matchId:matched.id,matchSha256:matched.sha256,reason:'Wrong lender draw',sourceReference:'Lender correction'}));
    assert.equal((await queue(f,'&kind=unmatched_draw_release')).json().items[0].amountCents,'12000');assert.equal((await f.get(f.C)).json().currentCheck.remainingCents,'0');
  }finally{await f.close();}
});
test('a carrier approval exception uses only the unmatched cents on that decision and its source remains protected by financial grants',async()=>{
  const f=await manualClaimFixture({collections:true,collectionReviewer:true});
  try{
    const {decision,F}=await createApprovedRelease(f.app,f.claim.id,'writer','reviewer');
    const req=await queue(f);assert.equal(req.statusCode,200,req.body);const [row]=req.json().items;
    assert.deepEqual([row.kind,row.source.sha256,row.sourceReference,row.amountCents,row.apiPath],['unmatched_carrier_approval',decision.sha256,'Carrier release approval','10000',F]);
    const read=(await queue(f,'','reader')).json();assert.ok(!read.availableKinds.includes('unmatched_carrier_approval'));assert.deepEqual(read.items,[]);
    assert.equal((await queue(f,'&kind=unmatched_carrier_approval','reader')).statusCode,403);
    const X='/collection-applications/external',ext=saved(await f.post(X,{action:'record',sourceSystem:'QuickBooks',accountReference:'Texas',invoiceReference:'INV-A',invoiceDate:f.day,
      invoiceCents:'15000',receiptReference:'R-A',receiptTrace:'ACH-A',receiptDate:f.day,receiptCents:'13000',payerRole:'carrier',payerName:'Observed payer',
      applicationReference:'APP-A',applicationDate:f.day,appliedCents:'10000',evidence}));
    const rev=saved(await f.post(X+'/'+ext.id,{action:'verify',...fileHead(ext),reason:'Checked books'},randomUUID(),'reviewer'));
    const m=saved(await f.post('/depreciation-file',{action:'match_decision_receipt',...fileHead(decision),decisionId:decision.id,decisionSha256:decision.sha256,
      source:{kind:'external',sourceId:ext.id,reviewSha256:rev.sha256},amountCents:'10000',sourceReference:'Exact carrier release'}));
    assert.deepEqual((await queue(f)).json().items,[]);
    saved(await f.post('/depreciation-file',{action:'void_decision_match',...fileHead(m),matchId:m.id,matchSha256:m.sha256,reason:'Mismatched payment',sourceReference:'Controller correction'}));
    assert.deepEqual((await queue(f)).json().items,[row]);
  }finally{await f.close();}
});
