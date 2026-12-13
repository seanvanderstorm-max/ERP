import assert from 'node:assert/strict';
import {test} from 'node:test';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {readSectionSource} from '../src/lib/section-source.mjs';

async function fixture(){
  const id=()=>crypto.randomUUID(),sign=async({sha256,...event})=>({...event,sha256:await handoffReportHash(event)});
  const branchId=id(),propertyId=id(),customerId=id(),sectionId=id(),viewJobId=id(),sourceJobId=id();
  const ctx={tenantId:id(),entityId:id(),subject:id(),branchIds:[branchId],grants:['scope:read','jobs:read','properties:read']};
  const intake=await sign({id:id(),sectionId,jobId:viewJobId,kind:'register',revision:1,previousSha256:null,
    values:{name:'South roof'},actor:id(),createdAt:'2025-01-01T09:00:00.000Z'});
  const event=await sign({...intake,id:id(),jobId:sourceJobId,kind:'installation',revision:2,previousSha256:intake.sha256,
    values:{source:'Original handover document',layers:0}});
  const section={id:sectionId,name:'South roof',number:1,revision:2,originJobId:viewJobId,branchId,propertyId,customerId,
    intake,current:event,latestSha256:event.sha256};
  const target={branchId,propertyId,customerId,viewJobId,sourceJobId,sectionId,sourceEventId:event.id,sourceSha256:event.sha256};
  const base='/v1/jobs/'+viewJobId+'/roof-sections',requests=[];
  const api={
    session:async()=>ctx,
    request:async path=>{
      requests.push(path);
      if(path===base+'/'+sectionId+'/events/'+event.id+'?expectedSha256='+event.sha256)return {section,event};
      assert.equal(path,base+'/forms/installation');
      return {form:{kind:'installation',title:'Installation history',fields:[
        {key:'layers',label:'Observed layers'},{key:'source',label:'Information source'},{key:'detail',label:'Other details'}
      ]}};
    }
  };
  return {ctx,api,target,event,section,requests};
}
test('source detail binds the selected event and originating job while displaying named values through the viewing property',async()=>{
  const {ctx,api,target,requests}=await fixture();
  const result=await readSectionSource(api,ctx,target);
  assert.equal(result.event.jobId,target.sourceJobId);assert.notEqual(result.event.jobId,target.viewJobId);
  assert.deepEqual(result.fields,[{key:'layers',label:'Observed layers',value:0},{key:'source',label:'Information source',value:'Original handover document'}]);
  assert.equal(requests.length,2);
  const same=await readSectionSource(api,ctx,{...target,customerId:undefined});
  assert.equal(same.event.sha256,target.sourceSha256);
});
test('a changed source job, branch, property or event integrity prevents display',async()=>{
  const {ctx,api,target,event}=await fixture();
  await assert.rejects(readSectionSource(api,ctx,{...target,sourceJobId:crypto.randomUUID()}));
  await assert.rejects(readSectionSource(api,ctx,{...target,propertyId:crypto.randomUUID()}));
  await assert.rejects(readSectionSource(api,ctx,{...target,customerId:crypto.randomUUID()}));
  await assert.rejects(readSectionSource(api,ctx,{...target,branchId:crypto.randomUUID()}),{status:403});
  event.values.source='Altered evidence';
  await assert.rejects(readSectionSource(api,ctx,target));
});
test('source detail withholds results when branch access changes while fetching definitions',async()=>{
  const {ctx,api,target,requests}=await fixture();let checks=0;
  api.session=async()=>++checks===1?ctx:{...ctx,branchIds:[]};
  await assert.rejects(readSectionSource(api,ctx,target),{status:403});
  assert.equal(requests.length,2);assert.equal(checks,2);
});
