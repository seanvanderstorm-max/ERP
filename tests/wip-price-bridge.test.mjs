import test from 'node:test';
import assert from 'node:assert/strict';
import {authenticBridge,authenticPreview,authenticSignedChange,bridgeCommand,changeDraft,changeRegister,recordChange,validBridgeSource,validChangePage} from '../src/lib/wip-price-bridge.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),h='a'.repeat(64),job={id:uuid(1),branchId:uuid(2),customerId:uuid(3)};
const j='/v1/jobs/'+job.id,pin={id:uuid(4),revision:1,sha256:h},base={...pin,contractReference:'Signed roofing agreement',signedDate:'2026-01-02',originalAmountCents:'10000000',apiPath:j+'/signed-base/revisions/1'};
const day='2026-10-28',ts=day+'T15:00:00Z',evidence={kind:'external_reference',reference:'Owner-signed CO-04',sha256:'d'.repeat(64)};
const fields={reference:'CO-04',signer:'J. Owner',signedDate:day,effectiveDate:day,description:'Remove allowance',evidence,reason:null,amountCents:'-150000'};
const stamp=async d=>{const {sha256,...body}=d;return {...body,sha256:await handoffReportHash(body)};};
const event={...pin,changeId:pin.id,jobId:job.id,branchId:job.branchId,customerId:job.customerId,actor:'preparer',createdAt:ts,previousSha256:null,action:'record_change',status:'pending',data:fields,review:null,base,financialEffect:'none'};
const row={...pin,changeId:pin.id,sourceKind:'job_signed_change',jobId:job.id,customerId:job.customerId,reference:fields.reference,signedDate:day,effectiveDate:day,
  amountCents:fields.amountCents,verifiedAt:ts,baseSha256:base.sha256,instrumentSha256:evidence.sha256,apiPath:changeRegister(job)+'/'+pin.id+'/revisions/1'};
const draft={...fields,amount:'-1500.00'};
const preview={assignment:pin,base,openingCents:base.originalAmountCents,changes:[row],changeTotalCents:row.amountCents,closingCents:'9850000',claimScope:'available',jobScope:'available',conflicts:[],excludedDuplicates:[],otherBaseSources:[]};
test('a signed deduction retains its original cents and distinct new evidence on revision',async()=>{
  const cmd=recordChange(base,null,draft,day);assert.equal(cmd.amountCents,'-150000');assert.deepEqual(cmd.evidence,evidence);
  assert.throws(()=>recordChange(base,null,{...draft,amount:'0'},day));assert.throws(()=>recordChange(base,null,{...draft,signedDate:'2027-01-01'},day));
  const e=await stamp(event);assert.ok(await authenticSignedChange(e,job));assert.equal((changeDraft(e)).amount,'-1500.00');assert.equal(changeDraft(e).evidence.sha256,'');
  assert.ok(await validChangePage({items:[e],scope:'restricted',canRecord:true,base,nextAfterId:e.changeId},job,null));
  assert.equal(await validChangePage({items:[e],scope:'restricted',canRecord:true,base,nextAfterId:e.changeId},job,e.changeId),false);
});
test('checks source hashes, job links and arithmetic before displaying an accepted price',async()=>{
  const p=await stamp(preview);assert.ok(await authenticPreview(p,job));
  assert.equal(await authenticPreview(await stamp({...preview,closingCents:'10000000'}),job),false);
  assert.equal(await authenticPreview(await stamp({...preview,changes:[row,row],changeTotalCents:'-300000',closingCents:'9700000'}),job),false);
  assert.equal(validBridgeSource({...row,apiPath:'/v1/jobs/'+uuid(309)+'/signed-base'},job),false);
  const r={assignment:pin,preview:p,canSave:true,revision:0,sha256:null};
  assert.equal(bridgeCommand(r,'').previewSha256,p.sha256);assert.throws(()=>bridgeCommand({...r,preview:{...p,conflicts:[{reason:'Two different amounts'}]}},''));
  const saved=await stamp({...event,action:'save_price_bridge',cutoff:day,data:p});
  assert.ok(await authenticBridge(saved,job,day));assert.equal(await authenticBridge(saved,job,'2026-10-27'),false);
});
test('retains visible changes tied to a different base, and does not add them to a restricted preview',async()=>{
  const s={...row,baseSha256:'f'.repeat(64)},p=await stamp({...preview,changes:[],changeTotalCents:'0',closingCents:base.originalAmountCents,otherBaseSources:[s],claimScope:'restricted'});
  assert.ok(await authenticPreview(p,job));assert.equal(await authenticPreview(await stamp({...p,changes:[s]}),job),false);
});
