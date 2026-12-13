import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const id='10000000-0000-4000-8000-000000000010';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[],grants:['bank-adjustment-shadow:post']};
function client(){const calls=[],api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(url==='/auth/session'?{context,csrfToken:'memory-only'}:{records:[]}),{headers:{'content-type':'application/json'}});});return {api,calls};}
test('synthetic journal posting uses exact hash, current revision, CSRF and stable command identity',async()=>{
 const {api,calls}=client(),payload={reason:'Independent reviewed synthetic journal',sha256:'b'.repeat(64)};
 await api.bankAdjustmentShadowCommand('post',payload,'same-shadow-post',{id,revision:4});const c=calls.at(-1);
 assert.equal(c.url,'/v1/bank-adjustment-shadow/'+id+'/post');assert.equal(c.options.headers['if-match'],'4');assert.equal(c.options.headers['idempotency-key'],'same-shadow-post');assert.equal(c.options.headers['x-csrf-token'],'memory-only');assert.deepEqual(JSON.parse(c.options.body),payload);
 for(const action of ['clear','pay','release'])assert.throws(()=>api.bankAdjustmentShadowCommand(action,{},'invalid',{id,revision:4}));
});
test('ledger source and audit reads remain private and draft corrections use optimistic revisions',async()=>{
 const {api,calls}=client();for(const suffix of ['/sources','/settings','/'+id+'/versions','/'+id+'/export']){await api.bankAdjustmentShadowRead(suffix);const c=calls.at(-1);assert.equal(c.url,'/v1/bank-adjustment-shadow'+suffix);assert.equal(c.options.credentials,'same-origin');assert.equal(c.options.cache,'no-store');}
 const data={adjustmentId:id,adjustmentVersionId:id,targetJournalId:null,accountingDate:'2026-10-30'};await api.bankAdjustmentShadowCommand('update',{data},'same-update',{id,revision:7});const c=calls.at(-1);assert.equal(c.options.method,'PATCH');assert.equal(c.options.headers['if-match'],'7');assert.deepEqual(JSON.parse(c.options.body),{data});
});
