import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {collectionMember} from '../claim-collections/collection-job-journal.js';
import {costAccess} from '../job-costs/service.js';
import {scopedDocumentManifest} from './manifest.js';
import {proposalHash} from '../proposals/presentation.js';
import {ApiError} from '../domain/errors.js';
export async function evidenceRecoveryBasis(pool:Pool,ctx:RequestContext){
 return withScope(pool,ctx,async c=>{
  const now=await collectionMember(c,ctx,['documents:read','documents:export','records:export']);costAccess(now);
  const documents=await scopedDocumentManifest(c,now),sources=[];
  for(const kind of ['field','completion','cost']){
   const versions=(await c.query('SELECT v.id,v.snapshot,v.snapshot_sha256 FROM roof_ops.'+kind+'_version v WHERE jsonb_array_length(COALESCE(v.snapshot#>\'{data,documents}\',\'[]\'::jsonb))>0 ORDER BY v.id')).rows;
   for(const r of versions){const s=r.snapshot;if(proposalHash(s)!==r.snapshot_sha256)throw new ApiError('DOCUMENT_RECOVERY_INTEGRITY',503,'Review checksum failed');
    for(const p of s.data.documents){const hit=(await c.query('SELECT v.sha256,v.scan_state FROM roof_ops.document d JOIN roof_ops.document_version v ON (v.tenant_id,v.entity_id,v.document_id)=(d.tenant_id,d.entity_id,d.id) WHERE d.job_id=$1 AND d.id=$2 AND v.id=$3',[s.jobId,p.documentId,p.versionId])).rows[0];
     if(!hit)throw new ApiError('DOCUMENT_RECOVERY_INTEGRITY',503,'Document reference is unavailable for the original job');
     sources.push({kind,review:r.id,sha256:r.snapshot_sha256,document:p.documentId,version:p.versionId,verdict:hit.scan_state,content:hit.sha256});}
   }
  }
  const counts=(await c.query('SELECT scan_state AS verdict,count(*)::int AS editions FROM roof_ops.document_version GROUP BY scan_state ORDER BY scan_state')).rows;
  return {documents,verdicts:counts,references:sources.length,basisSha256:proposalHash({documents,counts,sources})};
 },true);
}