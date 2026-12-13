import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {signedAmendmentFixture} from './helpers/signed-amendment.js';
import {presentedAmendmentFixture} from './helpers/presented-amendment.js';
import {branchA2Id} from './helpers/principals.js';

const Q='/v1/customer-authority-queue';
test('branch queue pages independently of a complete, audited, checksum-bound export and a signed change awaiting verification reopens its row',async()=>{
  const f=await signedAmendmentFixture(),branchId=f.job.branchId;
  const restricted=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='contracts:export')})});
  try{
    const get=(path:string,actor='writer')=>f.app.inject({url:Q+path,headers:{authorization:actor}});
    const send=(payload:object)=>f.app.inject({method:'POST',url:Q+'/export',headers:{authorization:'writer'},payload});
    const base='?branchId='+branchId,all=base+'&status=all',created:string[]=[];
    for(let i=0;i<52;i++){
      const r=await f.post(f.A,{...f.draftInput,title:i===0?'  Literal %_special change  ':'Additional claim change '+i});assert.equal(r.statusCode,201,r.body);created.push(r.json().event.amendmentId);
    }
    const page=await get(base+'&limit=7');assert.equal(page.statusCode,200,page.body);const first=page.json();assert.equal(first.items.length,7);assert.ok(first.nextAfterId);assert.equal(first.canExport,true);
    const more=await get(base+'&limit=100&afterId='+first.nextAfterId);
    const allOpen=[...first.items,...more.json().items];assert.equal(more.json().nextAfterId,null);assert.deepEqual(allOpen.map(x=>x.amendmentId),created.sort());
    assert.ok(allOpen.every(x=>x.nextAction==='price_draft'&&x.jobId===f.job.id&&x.claimId===f.claim.id&&x.customerName==='Manual claim customer'));
    const closed=(await get(base+'&status=closed')).json();assert.equal(closed.items.length,1);assert.equal(closed.items[0].amendmentId,f.amendment.amendmentId);assert.equal(closed.items[0].nextAction,'none');
    const search=(await get(base+'&search='+encodeURIComponent('  %_SPEcial  '))).json();assert.equal(search.search,'%_SPEcial');assert.equal(search.items.length,1);
    assert.equal((await get('?branchId='+branchA2Id)).statusCode,403);assert.equal((await get(base,'offsite')).statusCode,403);
    assert.equal((await get(base+'&limit=101')).statusCode,400);assert.equal((await get(base+'&status=unknown')).statusCode,400);
    const limited=await restricted.inject({url:Q+base+'&limit=1'});assert.equal(limited.statusCode,200,limited.body);assert.equal(limited.json().canExport,false);
    assert.equal((await restricted.inject({url:Q+'/export-preview'+base})).statusCode,403);
    const preview=await get('/export-preview'+all);assert.equal(preview.statusCode,200,preview.body);assert.equal(preview.json().count,53);
    const command={branchId,status:'all',search:'',expectedSha256:preview.json().sha256};
    assert.equal((await restricted.inject({method:'POST',url:Q+'/export',payload:command})).statusCode,403);
    const download=await send(command);assert.equal(download.statusCode,200,download.body);assert.match(String(download.headers['content-disposition']),/^attachment;/);
    const bytes=download.rawPayload,digest=createHash('sha256').update(bytes).digest('hex'),{sha256,exportId,capturedAt,...contents}=download.json();
    assert.equal(contents.items.length,53);assert.equal(contents.count,53);assert.equal(contents.format,'roofus-customer-authority-queue-v1');
    assert.equal(sha256,proposalHash(contents));assert.equal(sha256,command.expectedSha256);assert.equal(download.headers['x-snapshot-sha256'],sha256);assert.equal(download.headers['x-content-sha256'],digest);
    assert.equal(download.headers['x-export-id'],exportId);assert.equal(Number(download.headers['content-length']),bytes.length);
    const audit=await withScope(f.db.owner,f.writer,async c=>(await c.query('SELECT * FROM roof_ops.customer_authority_queue_export_audit WHERE export_id=$1',[exportId])).rows[0],true);
    assert.deepEqual([audit.branch_id,audit.member_id,Number(audit.item_count),audit.snapshot_sha256,audit.content_sha256,audit.captured_at.toISOString()],[branchId,f.writer.subject,53,sha256,digest,capturedAt]);
    const staged=await f.post(f.T,{action:'record',expectedRevision:0,expectedSha256:null,priorAuthoritySha256:f.originalAuthority.sha256,changeType:'rescission',
      signerName:'Customer',signedDate:f.originalAuthority.signedDate,effectiveDate:f.originalAuthority.effectiveDate,reason:'Later signed rescission.',
      netChangeCents:'0',sourceAllocations:[],evidence:{kind:'external_reference',reference:'Later signed copy',sha256:'d'.repeat(64)}});
    assert.equal(staged.statusCode,201,staged.body);assert.equal((await send(command)).statusCode,409);
    const reopened=(await get(base+'&search='+encodeURIComponent(f.amendment.title))).json().items[0];
    assert.equal(reopened.nextAction,'verify_signed_instrument');assert.equal(reopened.effectiveAuthority.sha256,f.signed.sha256);assert.equal(reopened.pendingInstrument.sha256,staged.json().event.sha256);
    assert.equal((await get(base+'&status=closed')).json().items.length,0);
  }finally{await restricted.close();await f.close();}
});
test('the queue preserves a pending presentation and a different working price, then routes the same decision to signature review or correction',async()=>{
  const f=await presentedAmendmentFixture();
  try{
    const row=async()=>{const res=await f.app.inject({url:Q+'?branchId='+f.job.branchId,headers:{authorization:'writer'}});assert.equal(res.statusCode,200,res.body);return res.json().items[0];};
    const p=f.presentation,D=f.amendPath+'/customer-decisions',initial=await row();assert.equal(initial.nextAction,'await_customer');
    const revised=await f.post(f.amendPath+'/pricing',{...f.price,expectedRevision:f.approved.revision,expectedSha256:f.approved.sha256,
      items:[{code:'ALT2',label:'Different working price',kind:'addition',amountCents:'13000'}]});assert.equal(revised.statusCode,201,revised.body);
    const working=await row();assert.equal(working.nextAction,'await_customer');assert.equal(working.preparationAction,'review_price');assert.equal(working.proposedNetCents,'13000');
    assert.equal(working.presentation.sha256,p.sha256);assert.equal(working.customerEdition.contentSha256,p.contentSha256);
    const staged=await f.post(D,{action:'record_signature',expectedRevision:0,expectedSha256:null,presentationRevision:p.revision,presentationSha256:p.sha256,
      signerName:p.intendedSigner,contentSha256:p.contentSha256,signedDate:p.presentedDate,evidence:{kind:'external_reference',reference:'Cabinet A1',sha256:'c'.repeat(64)}});
    assert.equal(staged.statusCode,201,staged.body);const awaiting=await row();assert.equal(awaiting.nextAction,'verify_signature');assert.equal(awaiting.decision.sha256,staged.json().event.sha256);
    const returned=await f.post(D,{action:'return_signature',expectedRevision:1,expectedSha256:awaiting.decision.sha256,reviewNote:'Confirm the signed date and source.'},randomUUID(),'reviewer');
    assert.equal(returned.statusCode,201,returned.body);const correction=await row();assert.equal(correction.nextAction,'correct_signature');assert.equal(correction.preparationAction,'review_price');
  }finally{await f.close();}
});
