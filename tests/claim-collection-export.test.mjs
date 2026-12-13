import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const uuid=n=>'12345678-1111-4000-8000-'+String(n).padStart(12,'0');
const grants=['jobs:read','claims:read','claim-collections:read','claim-collections:export'];
const ctx={subject:uuid(1),tenantId:uuid(2),entityId:uuid(3),branchIds:[uuid(4)],grants};
const claim={id:uuid(5),branchId:uuid(4)};
const session=(context=ctx,csrfToken='original-session')=>({context,csrfToken});
function fixture({initial=session(),final=session(),meta={},headers={},count=1}={}){
  const requests=[];
  const metadata={type:'metadata',format:'roofus-claim-collection-observations-v1',claimId:claim.id,description:'staff_reported_unverified',financialEffect:'none',...meta};
  const lines=[JSON.stringify(metadata)];
  for(let i=0;i<count;i++)lines.push(JSON.stringify({type:'observation',id:uuid(i+7),revision:1,data:{title:'Prêt à examiner'}}));
  const contents=lines.join('\n')+'\n';
  const api=new WorkspaceApi(async (url,options)=>{
    requests.push([url,options]);
    if(url==='/auth/session')return Response.json(requests.length===1?initial:final);
    return new Response(contents,{headers:{
      'content-type':'application/x-ndjson; charset=utf-8','x-export-id':uuid(6),'x-export-record-count':String(count),
      'x-content-sha256':createHash('sha256').update(contents).digest('hex'),...headers
    }});
  });
  return {api,contents,requests,run:signal=>api.exportClaimObservations(ctx,claim,signal)};
}

test('verifies the exact bytes and original sign-in before releasing a claim export above 2,000 records',async()=>{
  const f=fixture({count:2001}),out=await f.run();
  assert.equal(await out.blob.text(),f.contents);
  assert.equal(out.count,2001);assert.equal(out.exportId,uuid(6));
  assert.deepEqual(f.requests.map(([url])=>url),['/auth/session','/v1/claims/'+claim.id+'/collection-observation-export','/auth/session']);
  const request=f.requests[1][1];
  assert.equal(request.method,'POST');assert.equal(request.body,'{}');
  assert.equal(request.headers['x-csrf-token'],'original-session');assert.equal(request.cache,'no-store');
  assert.equal(request.credentials,'same-origin');assert.equal(request.redirect,'error');
  assert.equal((await fixture({count:0}).run()).count,0);
});

test('refuses collection export with missing grant, changed branch, sign-in or user',async()=>{
  for(const grant of grants){
    const f=fixture({initial:session({...ctx,grants:grants.filter(x=>x!==grant)})});
    await assert.rejects(f.run(),{status:403});assert.equal(f.requests.length,1);
  }
  for(const context of [{...ctx,branchIds:[uuid(20)]},{...ctx,grants:grants.slice(0,3)}])
    await assert.rejects(fixture({final:session(context)}).run(),{status:403});
  await assert.rejects(fixture({final:session(ctx,'new-cookie')}).run(),{status:403});
  await assert.rejects(fixture({final:session({...ctx,subject:uuid(9)})}).run(),{status:401});
});

test('refuses malformed metadata, mismatched claim, altered bytes and invalid response headers',async()=>{
  for(const change of [{meta:{claimId:uuid(11)}},{meta:{financialEffect:'posted'}},{meta:{type:'other'}},
    {headers:{'content-type':'text/html'}},{headers:{'x-content-sha256':'0'.repeat(64)}},
    {headers:{'x-export-record-count':'00'}},{headers:{'x-export-id':'untrusted'}}]){
    await assert.rejects(fixture(change).run(),{status:503});
  }
});

test('cancellation prevents the export request after the session check',async()=>{
  const signal=AbortSignal.abort(),f=fixture();
  await assert.rejects(f.run(signal));assert.equal(f.requests.length,1);
});
