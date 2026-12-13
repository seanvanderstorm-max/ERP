import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const id='10000000-0000-4000-8000-000000000010';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[],grants:['bank-preparation:write']};
const client=()=>{const calls=[],api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(url==='/auth/session'?{context,csrfToken:'memory-only'}:{records:[]}),{headers:{'content-type':'application/json'}});});return {api,calls};};

test('bank preparation commands preserve exact review acknowledgment, revision and retry identity',async()=>{
 const {api,calls}=client(),payload={reason:'Independent preparation review',sha256:'a'.repeat(64)};
 await api.bankPreparationCommand('accept',payload,'same-command',{id,revision:7});
 const call=calls.at(-1);assert.equal(call.url,'/v1/bank-preparation/'+id+'/accept');assert.equal(call.options.method,'POST');assert.equal(call.options.headers['if-match'],'7');assert.equal(call.options.headers['idempotency-key'],'same-command');assert.equal(call.options.headers['x-csrf-token'],'memory-only');assert.deepEqual(JSON.parse(call.options.body),payload);
 assert.throws(()=>api.bankPreparationCommand('post',{},'forbidden',{id,revision:7}));
});

test('bank CSV uploads normalize browser MIME differences while preserving bytes and private upload controls',async()=>{
 for(const type of ['text/csv','','text/plain','application/vnd.ms-excel']){const {api,calls}=client(),file=new File(['external_id,posted_date,description,amount_cents\nx,2026-10-01,Deposit,100\n'],'statement.csv',{type});await api.upload(id,file,'stable-csv');const call=calls.at(-1);assert.equal(call.options.headers['x-document-type'],'text/csv');assert.equal(call.options.headers['content-type'],'application/octet-stream');assert.equal(call.options.headers['idempotency-key'],'stable-csv');assert.equal(call.options.body,file);}
 const {api}=client();assert.throws(()=>api.upload(id,new File(['x'.repeat(1024*1024+1)],'statement.csv',{type:'text/csv'}),'large'),e=>e.status===400);assert.throws(()=>api.upload(id,new File(['x'],'statement.txt',{type:'text/csv'}),'extension'),e=>e.status===400);
});
