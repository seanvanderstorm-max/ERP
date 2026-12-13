import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {collectionMember,pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {fieldAccess} from '../field/service.js';
import {completionAccess} from '../completion/service.js';
import {costAccess} from '../job-costs/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {id,type V} from '../claims/amendment-base.js';
import {authorizeJob} from './service.js';
export async function documentReviewUsage(pool:Pool,ctx:RequestContext,jobId:string,documentId:string,versionId:string,q:V){
 const limit=pageLimit(q.limit),after=q.afterId?id(q.afterId):null;
 return withScope(pool,ctx,async c=>{
   const now=await collectionMember(c,ctx,['jobs:read','documents:read']);await authorizeJob(c,now,id(jobId),'documents:read');
   const target=await c.query('SELECT v.id FROM roof_ops.document d JOIN roof_ops.document_version v ON (v.tenant_id,v.entity_id,v.document_id)=(d.tenant_id,d.entity_id,d.id) WHERE d.job_id=$1 AND d.id=$2 AND v.id=$3',[jobId,id(documentId),id(versionId)]);
   if(!target.rowCount)throw new ApiError('NOT_FOUND',404,'Document edition is unavailable.');
   const items:V[]=[];
   for(const [prefix,label,authorize] of [['field','Daily field report',fieldAccess],['completion','Production review',completionAccess],['cost','Job cost review',costAccess]] as const){
     try{authorize(now);}catch(e){if(e instanceof ApiError&&e.status===403)continue;throw e;}
     const rows=(await c.query('SELECT v.id,v.snapshot,v.snapshot_sha256 FROM roof_ops.'+prefix+'_version v JOIN roof_ops.'+prefix+'_record r ON (r.tenant_id,r.entity_id,r.id)=(v.tenant_id,v.entity_id,v.record_id) WHERE r.job_id=$1 AND (v.snapshot->\'data\'->\'documents\') @> $2::jsonb AND ($3::uuid IS NULL OR v.id>$3) ORDER BY v.id LIMIT $4',[jobId,JSON.stringify([{documentId,versionId}]),after,limit+1])).rows;
     for(const v of rows){const s=v.snapshot;if(s.jobId!==jobId||proposalHash(s)!==v.snapshot_sha256)throw new ApiError('DOCUMENT_USE_INTEGRITY',503,'Review edition is inconsistent.');
       items.push({id:v.id,recordId:s.id,revision:s.revision,state:s.state,title:s.data.title,kind:label,sha256:v.snapshot_sha256});}
   }
   items.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);const slice=items.slice(0,limit);
   return {items:slice,nextAfterId:items.length>limit?slice.at(-1)!.id:null};
 },true);
}