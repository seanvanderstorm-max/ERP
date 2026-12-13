import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {supplementClaim,supplementMember,supplementRetained,supplementSource,supplementVersion} from './service.js';
import {worksheetLinksManifest} from './worksheet-links.js';
import {packageEditionManifest} from './package-editions.js';
import {packageReviewManifest} from './package-reviews.js';
import {packageSubmissionManifest} from './package-submissions.js';
import {correspondenceManifest} from './submission-correspondence.js';
import {determinationManifest} from './submission-determinations.js';
import {allocationManifest} from './determination-allocations.js';
import {lifecycleManifest} from './submission-lifecycle.js';
type V=Record<string,any>;
const bad=():never=>{throw new ApiError('SUPPLEMENT_INTEGRITY',503,'Supplement history is inconsistent');};
export async function scopedSupplementsManifest(c:PoolClient,ctx:RequestContext){
 if(!(await c.query('SELECT 1 FROM roof_ops.insurance_supplement LIMIT 1')).rowCount){const records:any[]=[],versions:any[]=[],commands:any[]=[];return {records,versions,commands,sha256:proposalHash({records,versions,commands})};}
 const now=await supplementMember(c,ctx,'supplements:read',false),branches=now.branchIds;
 const records=(await c.query('SELECT * FROM roof_ops.insurance_supplement WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[branches])).rows;
 const versions=(await c.query('SELECT v.* FROM roof_ops.insurance_supplement_version v JOIN roof_ops.insurance_supplement r ON r.tenant_id=v.tenant_id AND r.entity_id=v.entity_id AND r.id=v.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY v.record_id,v.number',[branches])).rows;
 const commands=(await c.query('SELECT d.* FROM roof_ops.insurance_supplement_command d JOIN roof_ops.insurance_supplement r ON r.tenant_id=d.tenant_id AND r.entity_id=d.entity_id AND r.id=d.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY d.subject,d.key',[branches])).rows;
 for(const raw of records){const r=mapRow(raw) as V,{claim}=await supplementClaim(c,now,r.claimId,'supplements:read',false,true),history=versions.filter(v=>v.record_id===r.id);await supplementRetained(c,r);await supplementSource(c,r,claim);
  if(history.length!==r.revision||stableJSON(history.at(-1)?.snapshot)!==stableJSON(r))bad();
  for(const [i,v] of history.entries()){if(v.number!==i+1)bad();await supplementVersion(c,r,v);}
 }
 const seen=new Set<string>();for(const cmd of commands){const v=versions.find(x=>x.id===cmd.response?.versionId);if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad();seen.add(v.id);}if(seen.size!==versions.length)bad();
 const {worksheetLinks,worksheetReversals}=await worksheetLinksManifest(c,branches,new Map(records.map(raw=>[raw.id,mapRow(raw)])));
 const packageEditions=await packageEditionManifest(c,branches,worksheetLinks,worksheetReversals);
 const packageReviews=await packageReviewManifest(c,branches,packageEditions);
 const packageSubmissions=await packageSubmissionManifest(c,branches,packageReviews);
 const submissionCorrespondence=await correspondenceManifest(c,branches,packageSubmissions);
 const submissionDeterminations=await determinationManifest(c,branches,packageSubmissions);
 const determinationAllocations=await allocationManifest(c,submissionDeterminations,packageEditions);
 const submissionLifecycle=await lifecycleManifest(c,branches,packageSubmissions);
 const manifest={records,versions,commands,...(worksheetLinks.length?{worksheetLinks}:{}),...(worksheetReversals.length?{worksheetReversals}:{}),
   ...(packageEditions.length?{packageEditions}:{}),...(packageReviews.length?{packageReviews}:{}),...(packageSubmissions.length?{packageSubmissions}:{}),
   ...(submissionCorrespondence.length?{submissionCorrespondence}:{}),...(submissionDeterminations.length?{submissionDeterminations}:{}),
   ...(determinationAllocations.length?{determinationAllocations}:{}),...(submissionLifecycle.length?{submissionLifecycle}:{})};
 return {...manifest,sha256:proposalHash(manifest)};
}
export const supplementsManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedSupplementsManifest(c,ctx),true);
