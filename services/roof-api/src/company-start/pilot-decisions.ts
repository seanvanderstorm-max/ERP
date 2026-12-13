import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {ApiError} from '../domain/errors.js';
import {id,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {fieldAccess} from '../field/service.js';
import {caseAccess} from '../delivery-resolution/service.js';
import {permitted} from './service.js';
import {latestStart,publicEvent,recordStart} from './journal.js';
import {startBranch} from './service.js';
import {currentExceptions,areas} from './weekly-exceptions.js';
import {requireCompanyPilotAuthorization} from './pilot-authorization.js';
import type {ScannerQualification} from '../documents/service.js';
export const pilotAreas=[...areas,'finance'];
const bad=(s:string):never=>{throw new ApiError('INVALID_PILOT',400,s);};
const conflict=(s:string):never=>{throw new ApiError('PILOT_CHANGED',409,s);};
export async function pilotAccess(c:PoolClient,ctx:RequestContext,branchId:string,grant:string){
 const {now}=await startBranch(c,ctx,branchId),full=await financeMember(c,now,grant,false);requireGrant(full,grant,branchId);return full;
}
export function visiblePilotAreas(now:RequestContext){return pilotAreas.filter(a=>a==='finance'||a==='sales'&&now.grants.includes('leads:read')||a==='field'&&permitted(now,fieldAccess)||a==='supplier'&&permitted(now,caseAccess)||a==='collections'&&['claim-collections:read','billing:read'].every(g=>now.grants.includes(g)));}
export async function pilotStates(c:PoolClient,branchId:string,visible=pilotAreas){
 const states:Record<string,V|null>={};for(const area of visible)states[area]=await latestStart(c,branchId,'pilot_'+area);return states;
}
export function pilotSummary(pool:Pool,ctx:RequestContext,branch:string){return withScope(pool,ctx,async c=>{const now=await pilotAccess(c,ctx,branch,'finance:read');return {branchId:branch,states:await pilotStates(c,branch,visiblePilotAreas(now))};},true);}
export function pilotHistory(pool:Pool,ctx:RequestContext,branch:string,area:string,beforeRevision?:string){
 if(!pilotAreas.includes(area))return bad('Choose a pilot area.');
 let before:number|null=null;if(beforeRevision!==undefined){if(!/^[1-9][0-9]*$/.test(beforeRevision))return bad('Choose a valid history cursor.');before=Number(beforeRevision);if(!Number.isSafeInteger(before)||before>2147483647)return bad('Choose a valid history cursor.');}
 return withScope(pool,ctx,async c=>{const now=await pilotAccess(c,ctx,branch,'finance:read');if(!visiblePilotAreas(now).includes(area))throw new ApiError('FORBIDDEN',403,'Access to the underlying business area is required.');
 const rows=(await c.query('SELECT * FROM roof_ops.company_start_event WHERE branch_id=$1 AND kind=$2 AND ($3::integer IS NULL OR revision<$3::integer) ORDER BY revision DESC LIMIT 26',[branch,'pilot_'+area,before])).rows;
 const page=rows.slice(0,25).map(publicEvent);return {branchId:branch,area,items:page,nextBeforeRevision:rows.length>25?page.at(-1)?.revision??null:null};},true);
}
export function pilotCommand(pool:Pool,ctx:RequestContext,branch:string,cmd:V,scanner:ScannerQualification={status:'unconfigured',identity:null},nowMs=Date.now()){
 const prepare=cmd.action==='prepare';if(!prepare&&cmd.action!=='review')return bad('Choose a pilot action.');
 exact(cmd,prepare?['action','area','revision','requestId','mode','evidence','note']:['action','area','revision','requestId','preparedSha256','decision','note']);
 const area=cmd.area;if(!pilotAreas.includes(area))return bad('Choose a pilot area.');if(!Number.isSafeInteger(cmd.revision)||cmd.revision<0)return bad('Choose a valid edition.');
 const note=wording(cmd.note,1500,'the pilot note'),key=id(cmd.requestId),commandSha256=proposalHash(cmd);
 return withScope(pool,ctx,async c=>{const now=await pilotAccess(c,ctx,branch,prepare?'finance:write':'finance:review');
 if(!visiblePilotAreas(now).includes(area))throw new ApiError('FORBIDDEN',403,'Access to the underlying business area is required.');
 // Both pilot modes snapshot current branch exceptions and finance items. A
 // rehearsal label cannot turn company records into synthetic test data.
 await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([now.tenantId,now.entityId,branch,'company-start'])]);
 const replay=(await c.query('SELECT * FROM roof_ops.company_start_event WHERE branch_id=$1 AND actor=$2 AND request_id=$3',[branch,now.subject,key])).rows[0];
 if(replay){const e=publicEvent(replay);return e.facts.commandSha256===commandSha256?e:conflict('This request already belongs to another pilot decision.');}
 if(prepare)await requireCompanyPilotAuthorization(c,now,branch,scanner,nowMs);
 const kind='pilot_'+area,prior=await latestStart(c,branch,kind);if((prior?.revision??0)!==cmd.revision)return conflict('A newer pilot edition exists.');
 let facts:V;if(prepare){const mode=cmd.mode;if(!['company','rehearsal'].includes(mode))return bad('Identify actual company evidence or a rehearsal.');const evidence=wording(cmd.evidence,1000,'an evidence reference');
 const packet=await currentExceptions(c,now,branch);if(area!=='finance'&&!packet.areas.includes(area))throw new ApiError('FORBIDDEN',403,'Access to the underlying business area is required.');
 const items=area==='finance'?(await c.query("SELECT id,revision,data->>'title' AS label,state AS action,prepared_by AS owner,'Entity finance preparer' AS role,'finance' AS area FROM roof_ops.finance_record WHERE state IN ('draft','in_review') ORDER BY id")).rows:packet.items.filter(i=>i.area===area);
 facts={status:'prepared',mode,area,evidence,note,week:packet.week,asOf:packet.asOf,items,sourceSha256:proposalHash({branch,area,asOf:packet.asOf,items}),commandSha256};
 }else{if(!prior||prior.facts.status!=='prepared'||prior.sha256!==cmd.preparedSha256)return conflict('Select the exact prepared pilot edition.');
 if(now.subject===prior.actor)throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'Another person must review this pilot.');
 if(!['approved','changes_requested','deferred'].includes(cmd.decision))return bad('Choose a pilot decision.');facts={...prior.facts,status:cmd.decision,preparedBy:prior.actor,preparedAt:new Date(prior.at).toISOString(),preparedRevision:prior.revision,preparedSha256:prior.sha256,reviewNote:note,commandSha256};}
 return recordStart(c,now,branch,kind,cmd.revision,key,facts);
 });}
