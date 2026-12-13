/**
 * UNREGISTERED DEVELOPMENT DRAFT. This is not a download endpoint. It has no
 * export audit record, delivery controls, production authorization review, or
 * large-data operating limits and must not be registered or deployed as one.
 */
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {claimMember} from '../claims/service.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {scopedCollectionObservationsManifest} from './manifest.js';

/**
 * Prepare a minimized, staff-reported JSON projection from one coherent
 * snapshot. The explicit export grant is never added to default membership.
 * Command receipts, actors and full claim snapshots are intentionally omitted;
 * this projection is NOT a backup or complete audit record.
 */
export async function prepareCollectionExportDraft(pool:Pool,ctx:RequestContext){
 for(let attempt=0;;attempt++)try{
  return await withScope(pool,ctx,async c=>{
   const now=await claimMember(c,ctx,'claim-collections:export');
   requireGrant(now,'claim-collections:read');
   const branches=now.branchIds.map(x=>x.toLowerCase()).sort();
   if(!branches.length||new Set(branches).size!==branches.length||branches.length!==ctx.branchIds.length)
    throw new ApiError('FORBIDDEN',403,'Current explicit branch scope required');
   // Lock each active branch, in stable order, before reading the snapshot.
   // This prevents branch deactivation from passing an in-flight preparation.
   for(const id of branches){
    if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[id])).rowCount)
     throw new ApiError('FORBIDDEN',403,'Current active branch scope required');
   }
   const manifest=await scopedCollectionObservationsManifest(c,{...now,branchIds:branches});
   const records=manifest.records.map(raw=>{
    const r=mapRow(raw) as Record<string,any>;
    return {id:r.id,claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,revision:r.revision,
      claimVersionId:r.source.claimVersionId,claimRevision:r.source.claimRevision,data:r.data};
   });
   const versions=manifest.versions.map(v=>({recordId:v.record_id,number:v.number,action:v.action,data:v.snapshot.data}));
   const content={format:'roofus-collection-export-draft-v1',scope:{tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:branches},
    description:'staff_reported_unverified',financialEffect:'none',backup:false,records,versions};
   return {...content,sha256:proposalHash(content)};
  },'repeatable-read');
 }catch(error){
  if(attempt<2&&['40001','40P01'].includes((error as {code?:string})?.code??''))continue;
  throw safeDatabaseError(error);
 }
}
