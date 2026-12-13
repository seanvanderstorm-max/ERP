import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const id='10000000-0000-4000-8000-000000000010';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[],grants:['bank-adjustments:write']};
function client(){const calls=[],api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(url==='/auth/session'?{context,csrfToken:'memory-only'}:{records:[]}),{headers:{'content-type':'application/json'}});});return {api,calls};}

test('bank adjustment review sends exact hash, current revision, CSRF and stable replay identity without posting actions',async()=>{
 const {api,calls}=client(),payload={reason:'Independent exact source and proposed treatment review',sha256:'b'.repeat(64)};
 await api.bankAdjustmentCommand('accept',payload,'same-adjustment-review',{id,revision:4});
 const call=calls.at(-1);assert.equal(call.url,'/v1/bank-adjustments/'+id+'/accept');assert.equal(call.options.method,'POST');assert.equal(call.options.headers['if-match'],'4');assert.equal(call.options.headers['idempotency-key'],'same-adjustment-review');assert.equal(call.options.headers['x-csrf-token'],'memory-only');assert.deepEqual(JSON.parse(call.options.body),payload);
 for(const action of ['post','clear','pay','release'])assert.throws(()=>api.bankAdjustmentCommand(action,{},'not-authorized',{id,revision:4}));
});

test('historical audit and current handoff reads stay separate and private; updates preserve the exact selected origin',async()=>{
 const {api,calls}=client();
 for(const suffix of ['/sources','/'+id+'/versions','/'+id+'/export','/'+id+'/handoff']){await api.bankAdjustmentRead(suffix);const call=calls.at(-1);assert.equal(call.url,'/v1/bank-adjustments'+suffix);assert.equal(call.options.credentials,'same-origin');assert.equal(call.options.cache,'no-store');assert.equal(call.options.method,'GET');}
 const data={reviewId:id,reviewVersionId:id,itemKey:'bank:'+id+':line1',treatmentCode:'BANK-FEE',accountingDate:'2026-10-30',reference:'FEE-PROPOSED',acknowledgeProposedOnly:true};
 await api.bankAdjustmentCommand('update',{data},'same-adjustment-update',{id,revision:7});const call=calls.at(-1);assert.equal(call.options.method,'PATCH');assert.equal(call.url,'/v1/bank-adjustments/'+id);assert.deepEqual(JSON.parse(call.options.body),{data});assert.equal(call.options.headers['if-match'],'7');assert.equal(call.options.headers['idempotency-key'],'same-adjustment-update');
});
