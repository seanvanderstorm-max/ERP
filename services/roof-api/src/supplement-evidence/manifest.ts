import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {supplementMember,supplementRow,supplementRetained} from '../supplements/service.js';
import {evidenceSource,evidenceRetained,evidenceVersion} from './service.js';
type V=Record<string,any>;
const bad=():never=>{throw new ApiError('EVIDENCE_INTEGRITY',503,'Evidence history is inconsistent');};
export async function scopedSupplementEvidenceManifest(c:PoolClient,ctx:RequestContext){
 if(!(await c.query('SELECT 1 FROM roof_ops.supplement_evidence LIMIT 1')).rowCount){const records:any[]=[],versions:any[]=[],commands:any[]=[];return {records,versions,commands,sha256:proposalHash({records,versions,commands})};}
 const now=await supplementMember(c,ctx,'supplements:read',false),branches=now.branchIds;
 const records=(await c.query('SELECT * FROM roof_ops.supplement_evidence WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[branches])).rows;
 const versions=(await c.query('SELECT v.* FROM roof_ops.supplement_evidence_version v JOIN roof_ops.supplement_evidence r ON r.tenant_id=v.tenant_id AND r.entity_id=v.entity_id AND r.id=v.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY v.record_id,v.number',[branches])).rows;
 const commands=(await c.query('SELECT d.* FROM roof_ops.supplement_evidence_command d JOIN roof_ops.supplement_evidence r ON r.tenant_id=d.tenant_id AND r.entity_id=d.entity_id AND r.id=d.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY d.subject,d.key',[branches])).rows;
 for(const raw of records){const r=mapRow(raw) as V,{r:supp}=await supplementRow(c,now,r.supplementId,'supplements:read',false,true),history=versions.filter(v=>v.record_id===r.id);await supplementRetained(c,supp);await evidenceRetained(c,r);await evidenceSource(c,r,supp);
  if(history.length!==r.revision||stableJSON(history.at(-1)?.snapshot)!==stableJSON(r))bad();for(const [i,v] of history.entries()){if(v.number!==i+1)bad();await evidenceVersion(c,r,v);}
 }
 const seen=new Set<string>();for(const cmd of commands){const v=versions.find(x=>x.id===cmd.response?.versionId);if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad();seen.add(v.id);}if(seen.size!==versions.length)bad();
 return {records,versions,commands,sha256:proposalHash({records,versions,commands})};
}
export const supplementEvidenceManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedSupplementEvidenceManifest(c,ctx),true);
