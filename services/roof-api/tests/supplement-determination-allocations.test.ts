import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {supplementCommand} from '../src/supplements/service.js';
import {linkedPackageFixture} from './helpers/linked-package.js';

async function recordDecision(f:Awaited<ReturnType<typeof linkedPackageFixture>>,approvedCents:string){
  const submission=await f.recordApprovedSubmission(),base='/package-submissions/'+submission.id+'/determinations';
  const cmd={expectedRevision:0,expectedSha256:null,submissionSha256:submission.sha256,determinationDate:submission.submittedDate,
    sourceReference:'Carrier written decision 01',reason:'Reviewed the submitted items',decision:'partial_approval',approvedCents,replacementReason:null};
  const result=await f.postPackage(base,cmd);assert.equal(result.statusCode,201,result.body);const d=result.json().event;
  return {submission,base,path:base+'/line-allocations',cmd,d,pin:{determinationRevision:d.revision,determinationSha256:d.sha256,expectedRevision:0,expectedSha256:null}};
}
test('staff itemize and correct an existing carrier decision across submitted lines and the unlinked remainder without replacing the decision',async()=>{
  const f=await linkedPackageFixture({collections:true});
  try{
    const {base,path,cmd,d,pin}=await recordDecision(f,'7500'),start=(await f.getPackage(path)).json();
    assert.equal(start.coverageStatus,'unlinked_remainder');assert.equal(start.determination.sourceReference,cmd.sourceReference);
    assert.deepEqual(start.candidates.map((x:{requestedCents:string})=>x.requestedCents),['9000','3000','9000']);
    const row=(code:string|null,approvedCents:string,deniedCents:string,unresolvedCents:string)=>({linkId:code?f.link.id:null,code,approvedCents,deniedCents,unresolvedCents});
    const lines=[row('FIELD','6000','1000','2000'),row('FLASH','1500','1000','500'),row(null,'0','6000','3000')];
    const input={...pin,note:'Itemization from the retained carrier decision.',lines};
    for(const badRows of [lines.slice(0,2),[lines[0],lines[0],lines[2]],[lines[0],row('OTHER','1500','1000','500'),lines[2]],
      [row('FIELD','5999','1001','2000'),lines[1],lines[2]],[row('FIELD','6000','1000','1999'),lines[1],lines[2]]])
      assert.equal((await f.postPackage(path,{...input,lines:badRows})).statusCode,400);
    assert.equal((await f.getPackage(path,'offsite')).statusCode,404);assert.equal((await f.postPackage(path,input,randomUUID(),'reader')).statusCode,403);
    const keys=[randomUUID(),randomUUID()];const races=await Promise.all(keys.map(key=>f.postPackage(path,input,key)));
    const win=races.findIndex(r=>r.statusCode===201);assert.deepEqual(races.map(r=>r.statusCode).sort(),[201,409]);
    const first=races[win]!.json().event;assert.equal(first.determinationId,d.id);
    assert.deepEqual(first.totals,{requestedCents:'21000',approvedCents:'7500',deniedCents:'8000',unresolvedCents:'5500'});
    const corrected=await f.postPackage(path,{...input,expectedRevision:1,expectedSha256:first.sha256,note:'Clarified the remainder status.',
      lines:[lines[0],lines[1],row(null,'0','7000','2000')]});
    assert.equal(corrected.statusCode,201,corrected.body);const second=corrected.json().event;
    const aggregate=(await f.getPackage(base+'/history')).json().items;assert.deepEqual(aggregate,[d]);
    assert.deepEqual((await f.getPackage(path+'/history?determinationRevision=1')).json().items,[second,first]);
    const manifest=await supplementsManifest(f.db.pool,f.writer);
    assert.deepEqual(manifest.determinationAllocations?.map(v=>v.event),[first,second]);
    const handoff=await f.get('/handoff');assert.equal(handoff.statusCode,200,handoff.body);
    assert.deepEqual(handoff.json().report.supplements.items[0].workflow.submissions[0].determinations[0].lineAllocationHistory,[first,second]);
    const changed=await f.postPackage(base,{...cmd,expectedRevision:1,expectedSha256:d.sha256,decision:'denial',approvedCents:'0',replacementReason:'New carrier determination.'});
    assert.equal(changed.statusCode,201,changed.body);const latest=changed.json().event;
    assert.equal((await f.getPackage(path)).json().latest,null);assert.equal((await f.getPackage(path+'?determinationRevision=1')).json().currentDetermination,false);
    assert.deepEqual((await f.postPackage(path,{...input,lines:[...lines].reverse()},keys[win])).json().event,first);
    assert.equal((await f.postPackage(path,{...input,expectedRevision:2,expectedSha256:second.sha256})).statusCode,409);
    const denied={...pin,determinationRevision:2,determinationSha256:latest.sha256,note:'Recorded the full denial from the same submitted lines.',
      lines:[row('FIELD','0','9000','0'),row('FLASH','0','3000','0'),row(null,'0','9000','0')]};
    assert.equal((await f.postPackage(path,{...denied,lines:[denied.lines[0],denied.lines[1],row(null,'0','8999','1')]})).statusCode,400);
    assert.equal((await f.postPackage(path,denied)).statusCode,201);
  }finally{await f.close();}
});
test('overcovered submissions preserve original line amounts and reconcile explicit per-line request portions to the smaller recorded request',async()=>{
  const f=await linkedPackageFixture();
  try{
    await supplementCommand(f.db.pool,f.writer,'update',{data:{...f.supplement.data,requestedCents:'10000'}},randomUUID(),f.supplement.id,1);
    const {path,pin}=await recordDecision(f,'4000'),preview=(await f.getPackage(path)).json();assert.equal(preview.coverageStatus,'over_requested');
    assert.deepEqual(preview.candidates.map((r:{requestedCents:string})=>r.requestedCents),['9000','3000']);
    const lines=[{linkId:f.link.id,code:'FIELD',approvedCents:'3000',deniedCents:'3500',unresolvedCents:'1000'},
      {linkId:f.link.id,code:'FLASH',approvedCents:'1000',deniedCents:'1000',unresolvedCents:'500'}];
    const input={...pin,note:'Allocate only the submitted request.',lines};
    assert.equal((await f.postPackage(path,{...input,lines:[{...lines[0],deniedCents:'2000'},{...lines[1],deniedCents:'2500'}]})).statusCode,400);
    assert.equal((await f.postPackage(path,{...input,lines:[{...lines[0],unresolvedCents:'999'},lines[1]]})).statusCode,400);
    const saved=await f.postPackage(path,input);assert.equal(saved.statusCode,201,saved.body);
    assert.deepEqual(saved.json().event.lines.map((r:{requestedCents:string;sourceCents:string})=>[r.requestedCents,r.sourceCents]),[['7500','9000'],['2500','3000']]);
  }finally{await f.close();}
});
