import assert from 'node:assert/strict';
import {test} from 'node:test';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {verifySection,verifySectionHistory} from '../src/lib/roof-sections.mjs';

test('property sections retain their origin when opened from another job and verify history across page boundaries',async()=>{
  const job={id:crypto.randomUUID(),branchId:crypto.randomUUID(),propertyId:crypto.randomUUID(),customerId:crypto.randomUUID()};
  const sectionId=crypto.randomUUID(),origin=crypto.randomUUID();
  const sign=async body=>({...body,sha256:await handoffReportHash(body)});
  const intake=await sign({id:crypto.randomUUID(),sectionId,jobId:origin,kind:'register',revision:1,previousSha256:null,values:{name:'Annex'}});
  const current=await sign({...intake,id:crypto.randomUUID(),jobId:job.id,kind:'installation',revision:2,previousSha256:intake.sha256,values:{},sha256:undefined});
  const section={...job,id:sectionId,originJobId:origin,number:1,revision:2,intake,current,latestSha256:current.sha256};
  await verifySection(section,job);
  await verifySectionHistory({items:[current],nextBeforeRevision:2},section);
  await verifySectionHistory({items:[intake],nextBeforeRevision:null},section,current);
  await assert.rejects(verifySection(section,{...job,propertyId:crypto.randomUUID()}));
  await assert.rejects(verifySectionHistory({items:[{...intake,values:{name:'Changed'}}],nextBeforeRevision:null},section,current));
  await assert.rejects(verifySectionHistory({items:[current],nextBeforeRevision:null},section));
});
