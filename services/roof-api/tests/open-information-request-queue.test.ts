import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {provisionMembership} from '../scripts/provision-identity.js';
import {claimCommand} from '../src/claims/service.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {createApp} from '../src/http/app.js';
import {countScopedRows,setupDatabase} from './helpers/database.js';
import {manualPackageFixture,packageForClaim} from './helpers/manual-package-fixture.js';
import {branchAId,branchA2Id,tenantAWriter} from './helpers/principals.js';

const queue='/v1/supplements/open-information-requests';
type Package=Awaited<ReturnType<typeof packageForClaim>>;
type Submitted={id:string;sha256:string;submittedDate:string};

test('the office request queue starts empty on an unpopulated company',async()=>{
  const db=await setupDatabase();
  let app;
  try {
    const grants=['jobs:read','claims:read','supplements:read'];
    const m=await provisionMembership(db.owner,{issuer:'https://empty-queue.example.test',subject:'coordinator',
      tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'fixture',reason:'Test empty office queue'});
    const ctx={...tenantAWriter,subject:m.id,grants};
    app=createApp({pool:db.pool,authenticate:async()=>ctx});
    assert.equal(await countScopedRows(db.pool,'job',ctx),0);
    const res=await app.inject({url:queue,headers:{authorization:'reader'}});
    assert.equal(res.statusCode,200,res.body);
    assert.deepEqual([res.json().items,res.json().nextCursor],[[],null]);
  } finally {await app?.close();await db.close();}
});

test('office queue orders and pages open requests across visible jobs and filters withdrawn submissions and undated requests',async()=>{
  const f=await manualPackageFixture({multiBranchWriters:true});
  try {
    const req=(query='',actor='reader')=>f.app.inject({url:queue+query,headers:{authorization:actor}});
    const read=async(query='',actor='reader')=>{
      const res=await req(query,actor);
      assert.equal(res.statusCode,200,res.body);
      return res.json();
    };
    const ids=(page:{items:{id:string}[]})=>page.items.map(i=>i.id);
    const addJob=async(branchId:string,number:string)=>{
      const job=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,
        propertyId:f.job.propertyId,branchId,number,name:'Roof '+number}})).result.record;
      const claim=(await claimCommand(f.db.pool,f.writer,'create',{jobId:job.id,jobRevision:job.revision,
        data:{...f.claimData,claimReference:'Claim '+number}},randomUUID())).result.record;
      return {job,claim,package:await packageForClaim(f,claim.id)};
    };
    const changeRequest=async(pkg:Package,submission:Submitted,note:string,dueDate:string|null,requestId:string|null=null)=>{
      const path='/package-submissions/'+submission.id+'/correspondence';
      const state=await pkg.getPackage(path,'writer');
      assert.equal(state.statusCode,200,state.body);
      const command={expectedRevision:state.json().revision,expectedSha256:state.json().latestSha256,submissionSha256:submission.sha256,
        kind:requestId?'reply':'information_request',observedDate:submission.submittedDate,sourceReference:'Carrier note',note,dueDate,requestId};
      const result=await pkg.postPackage(path,command);
      assert.equal(result.statusCode,201,result.body);
      return result.json().event;
    };
    const toggle=async(pkg:Package,submission:Submitted,action:string)=>{
      const path='/package-submissions/'+submission.id+'/lifecycle',state=await pkg.getPackage(path,'writer');
      const result=await pkg.postPackage(path,{expectedRevision:state.json().revision,expectedSha256:state.json().latest?.sha256??null,
        submissionSha256:submission.sha256,action,observedDate:submission.submittedDate,sourceReference:'Lender portal',reason:'Office verified the submission status'});
      assert.equal(result.statusCode,201,result.body);
    };
    const other=await addJob(branchAId,'QUEUE-SECOND'),privateJob=await addJob(branchA2Id,'QUEUE-PRIVATE');
    const a=await f.recordApprovedSubmission(),b=await other.package.recordApprovedSubmission(),foreign=await privateJob.package.recordApprovedSubmission();
    const dated=[a.submittedDate,b.submittedDate,foreign.submittedDate].sort().at(-1)!;
    const later=new Date(Date.parse(dated+'T12:00:00Z')+86400000).toISOString().slice(0,10);
    const a1=await changeRequest(f,a,'Photos',dated),a2=await changeRequest(f,a,'Diagram',dated),a3=await changeRequest(f,a,'Permit',null);
    const b1=await changeRequest(other.package,b,'Materials list',later),b2=await changeRequest(other.package,b,'Invoice',null);
    const secret=await changeRequest(privateJob.package,foreign,'Other branch only',dated);
    await toggle(other.package,b,'withdraw');
    const sameDue=[a1.id,a2.id].sort(),undated=[a3.id,b2.id].sort();
    const active=await read();
    assert.deepEqual(ids(active),[...sameDue,a3.id]);
    assert.deepEqual(ids(await read('?submissionStatus=withdrawn')),[b1.id,b2.id]);
    const full=await read('?submissionStatus=all');
    assert.deepEqual(ids(full),[...sameDue,b1.id,...undated]);
    assert.deepEqual(ids(await read('?submissionStatus=all','offsite')),[secret.id]);
    const duePage=await read('?submissionStatus=all&due=through&dueThrough='+dated);
    assert.deepEqual(ids(duePage),sameDue);
    assert.deepEqual(ids(await read('?submissionStatus=all&dueThrough='+later)),[...sameDue,b1.id]);
    assert.deepEqual(ids(await read('?submissionStatus=all&due=undated')),undated);
    for(const invalid of ['?due=through','?due=undated&dueThrough='+dated,'?submissionStatus=bogus','?cursor=garbage']){
      const res=await req(invalid);
      assert.equal(res.statusCode,400,res.body);
    }
    const summary=full.items.find((item:{id:string})=>item.id===b1.id);
    assert.deepEqual([summary.sha256,summary.job.id,summary.job.branchId,summary.claim.id,summary.supplement.id,
      summary.submission.id,summary.submission.sha256,summary.submission.status,summary.correspondenceRevision,summary.correspondenceSha256],
      [b1.sha256,other.job.id,branchAId,other.claim.id,other.package.supplement.id,b.id,b.sha256,'withdrawn',b2.revision,b2.sha256]);
    const firstPage=await read('?submissionStatus=all&limit=1'),seen=ids(firstPage);
    assert.ok(firstPage.nextCursor);
    const token=encodeURIComponent(firstPage.nextCursor);
    assert.equal((await req('?submissionStatus=withdrawn&limit=1&cursor='+token)).statusCode,400);
    assert.equal((await req('?submissionStatus=all&limit=1&cursor='+token,'offsite')).statusCode,400);
    let cursor=firstPage.nextCursor;
    while(cursor){
      const page=await read('?submissionStatus=all&limit=1&cursor='+encodeURIComponent(cursor));
      seen.push(...ids(page));
      assert.ok(seen.length<=full.items.length,'cursor repeated a record');
      cursor=page.nextCursor;
    }
    assert.deepEqual(seen,ids(full));
    const closed=await changeRequest(f,a,'Uploaded photographs',null,a1.id);
    assert.equal(closed.requestId,a1.id);
    assert.deepEqual(ids(await read()),[a2.id,a3.id]);
    await toggle(other.package,b,'reinstate');
    assert.deepEqual(ids(await read()),[a2.id,b1.id,...undated]);
    assert.deepEqual(ids(await read('?submissionStatus=withdrawn')),[]);
    await editRecord(f.db.pool,f.writer,{kind:'jobs',id:other.job.id,expectedRevision:other.job.revision,payload:{state:'archived'}});
    const archived=(await read()).items.find((item:{id:string})=>item.id===b1.id);
    assert.equal(archived.job.state,'archived');
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:read') WHERE id=$1",[f.writer.subject]);
    assert.equal((await req('','writer')).statusCode,403);
  } finally {await f.close();}
});
