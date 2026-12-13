import {authorizeJob} from '../documents/service.js';
import {evidenceSnapshot} from '../material-receipts/service.js';
import {verifyPrivateEvidence,sha} from '../claims/amendment-base.js';
import {conflict,exact,id,type Env,type V} from './model.js';
export async function support(env:Env,input:V,latest:boolean){exact(input,['jobId','documentId','versionId','sha256']);
 const p={jobId:id(input.jobId),documentId:id(input.documentId),versionId:id(input.versionId),sha256:input.sha256};if(!sha(p.sha256))return conflict('Choose a verified document edition.');
 await authorizeJob(env.c,env.ctx,p.jobId,'documents:read');
 if(latest){const doc=await evidenceSnapshot(env.c,p.jobId,p,true);if(!doc||doc.sha256!==p.sha256)return conflict('Choose the current clean source document.');}
 else await verifyPrivateEvidence(env.c,p.jobId,{...p,kind:'job_document'},false);return p;}
