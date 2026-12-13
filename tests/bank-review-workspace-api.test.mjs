import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const id='10000000-0000-4000-8000-000000000010';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[],grants:['bank-reviews:write']};
function client(){const calls=[],api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(url==='/auth/session'?{context,csrfToken:'memory-only'}:{records:[]}),{headers:{'content-type':'application/json'}});});return {api,calls};}
test('bank review commands preserve exact independent review, revision and stable replay identity',async()=>{
 const {api,calls}=client(),payload={reason:'Reviewed carried items and residual differences',sha256:'a'.repeat(64)};
 await api.bankReviewCommand('accept',payload,'same-review-command',{id,revision:4});
 const call=calls.at(-1);assert.equal(call.url,'/v1/bank-reviews/'+id+'/accept');assert.equal(call.options.method,'POST');assert.equal(call.options.headers['if-match'],'4');assert.equal(call.options.headers['idempotency-key'],'same-review-command');assert.equal(call.options.headers['x-csrf-token'],'memory-only');assert.deepEqual(JSON.parse(call.options.body),payload);
 assert.throws(()=>api.bankReviewCommand('post',{},'not-a-post',{id,revision:4}));
 assert.throws(()=>api.bankReviewCommand('clear',{},'not-a-clear',{id,revision:4}));
});
test('bank review reads remain private same-origin and updates preserve exact carry proposals',async()=>{
 const {api,calls}=client();await api.bankReviewRead('/'+id+'/versions');assert.equal(calls.at(-1).url,'/v1/bank-reviews/'+id+'/versions');assert.equal(calls.at(-1).options.credentials,'same-origin');assert.equal(calls.at(-1).options.cache,'no-store');
 const data={previousReviewId:id,matches:[{bankKey:'bank:private-version:line',bookKey:'book:payment:'+id}],dispositions:[],acknowledgeExceptions:true};await api.bankReviewCommand('update',{data},'same-update',{id,revision:7});const call=calls.at(-1);assert.equal(call.options.method,'PATCH');assert.equal(call.url,'/v1/bank-reviews/'+id);assert.deepEqual(JSON.parse(call.options.body),{data});assert.equal(call.options.headers['if-match'],'7');
});
