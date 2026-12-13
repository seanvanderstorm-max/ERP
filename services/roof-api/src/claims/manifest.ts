import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {claimData,claimJob,claimMember,claimRetained} from './service.js';
import {estimateSourceManifest} from './carrier-estimate.js';
import {worksheetManifest} from './variance-worksheet.js';
import {scopeMatchManifest} from './scope-matches.js';
import {worksheetQuestionManifest} from './worksheet-questions.js';
import {amendmentPreservation} from './customer-amendments.js';
import {customerEditionManifest} from './amendment-editions.js';
import {presentationManifest} from './amendment-presentations.js';
import {decisionManifest} from './amendment-decisions.js';
import {instrumentPreservation} from './amendment-instruments.js';
type V=Record<string,any>;
const bad=():never=>{throw new ApiError('CLAIM_INTEGRITY',503,'Claim history is inconsistent');};
export async function scopedClaimsManifest(c:PoolClient,ctx:RequestContext){
 if(!(await c.query('SELECT 1 FROM roof_ops.insurance_claim LIMIT 1')).rowCount){const records:any[]=[],versions:any[]=[],commands:any[]=[];return {records,versions,commands,sha256:proposalHash({records,versions,commands})};}
 const now=await claimMember(c,ctx,'claims:read',false),branches=now.branchIds;
 const records=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[branches])).rows;
 const versions=(await c.query('SELECT v.* FROM roof_ops.insurance_claim_version v JOIN roof_ops.insurance_claim r ON r.tenant_id=v.tenant_id AND r.entity_id=v.entity_id AND r.id=v.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY v.record_id,v.number',[branches])).rows;
 const commands=(await c.query('SELECT d.* FROM roof_ops.insurance_claim_command d JOIN roof_ops.insurance_claim r ON r.tenant_id=d.tenant_id AND r.entity_id=d.entity_id AND r.id=d.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY d.subject,d.key',[branches])).rows;
 for(const raw of records){const r=mapRow(raw) as V,job=await claimJob(c,now,r.jobId,'claims:read',false,true),history=versions.filter(v=>v.record_id===r.id);await claimRetained(c,r);
  if(r.branchId!==job.branchId||['branchId','customerId','propertyId'].some(k=>r.source?.[k]!==job[k])||!Number.isSafeInteger(r.source?.revision)||r.source.revision<1||r.source.revision>job.revision||stableJSON(Object.keys(r.source??{}).sort())!==stableJSON(['branchId','customerId','propertyId','revision'])||history.length!==r.revision||stableJSON(history.at(-1)?.snapshot)!==stableJSON(r))bad();
  for(const [i,v] of history.entries()){const s=v.snapshot;if(v.number!==i+1||v.action!==(i===0?'create':'update')||proposalHash(s)!==v.snapshot_sha256||s.id!==r.id||s.revision!==v.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||s.jobId!==r.jobId||s.branchId!==r.branchId||s.createdBy!==r.createdBy||i===0&&v.actor!==r.createdBy||stableJSON(s.source)!==stableJSON(r.source)||stableJSON(claimData(s.data))!==stableJSON(s.data))bad();}
 }
 const seen=new Set<string>();for(const cmd of commands){const v=versions.find(x=>x.id===cmd.response?.versionId);if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad();const s=v.snapshot,p=v.action==='create'?{jobId:s.jobId,jobRevision:s.source.revision,data:s.data}:{data:s.data};const h=proposalHash({action:v.action,recordId:v.action==='create'?null:v.record_id,expected:v.action==='create'?null:v.number-1,p});if(cmd.request_hash!==h)bad();seen.add(v.id);}if(seen.size!==versions.length)bad();
 const carrierEstimates=await estimateSourceManifest(c,branches,'carrier_estimate');
 const contractorScopes=await estimateSourceManifest(c,branches,'contractor_scope');
 const varianceWorksheets=await worksheetManifest(c,branches);
 const carrierStatements=await estimateSourceManifest(c,branches,'carrier_statement');
 const scopeMatches=await scopeMatchManifest(c,records.map(mapRow));
 const worksheetQuestions=await worksheetQuestionManifest(c,records.map(mapRow));
 const amendments=now.grants.includes('contracts:read')&&now.grants.includes('supplements:read')?await amendmentPreservation(c,records.map(mapRow)):{};
 const customerEditions='customerAmendments' in amendments?await customerEditionManifest(c,records.map(r=>r.id)):[];
 const amendmentPresentations=customerEditions.length?await presentationManifest(c,records.map(r=>r.id)):[];
 const amendmentDecisions=amendmentPresentations.length?await decisionManifest(c,records.map(r=>r.id)):[];
 const amendmentInstruments=amendmentDecisions.length?await instrumentPreservation(c,records.map(r=>r.id)):[];
 const manifest={records,versions,commands,...(carrierEstimates.length?{carrierEstimates}:{}),...(contractorScopes.length?{contractorScopes}:{}),...(varianceWorksheets.length?{varianceWorksheets}:{}),...(carrierStatements.length?{carrierStatements}:{}),...(scopeMatches.length?{scopeMatches}:{}),...(worksheetQuestions.length?{worksheetQuestions}:{}),...amendments,...(customerEditions.length?{customerEditions}:{}),...(amendmentPresentations.length?{amendmentPresentations}:{}),...(amendmentDecisions.length?{amendmentDecisions}:{}),...(amendmentInstruments.length?{amendmentInstruments}:{})};
 return {...manifest,sha256:proposalHash(manifest)};
}
export const claimsManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedClaimsManifest(c,ctx),true);
