import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {activeBuildPhase} from '../http/build-phase.js';
import {pilotAccess,pilotAreas,pilotStates,visiblePilotAreas} from './pilot-decisions.js';
import {id,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {latestStart,publicEvent,recordStart} from './journal.js';
const kind='sealed_pilot_packet';
async function access(c:PoolClient,ctx:RequestContext,branch:string){const n=await pilotAccess(c,ctx,branch,'finance:export');
 if(visiblePilotAreas(n).length!==pilotAreas.length)throw new ApiError('FORBIDDEN',403,'Access to all included business areas is required.');return n;}
async function current(c:PoolClient,branch:string){
 const states=await pilotStates(c,branch),missing=pilotAreas.filter(a=>states[a]?.facts.status!=='approved');
 const editions=pilotAreas.map(area=>({area,sha256:states[area]?.sha256??null}));return {states,missing,headSha256:proposalHash(editions)};
}
export const packetStatus=(pool:Pool,ctx:RequestContext,branch:string)=>withScope(pool,ctx,async c=>{await access(c,ctx,branch);const r=await current(c,branch),last=await latestStart(c,branch,kind);return {branchId:branch,missing:r.missing,headSha256:r.headSha256,revision:last?.revision??0,sealedHead:last?.facts.headSha256??null,activeRelease:activeBuildPhase()};},true);
export const sealPilot=(pool:Pool,ctx:RequestContext,branch:string,cmd:V)=>withScope(pool,ctx,async c=>{
 const now=await access(c,ctx,branch);exact(cmd,['headSha256','revision','requestId']);const key=id(cmd.requestId);
 await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([now.tenantId,now.entityId,branch,'company-start'])]);
 const prev=(await c.query('SELECT * FROM roof_ops.company_start_event WHERE branch_id=$1 AND actor=$2 AND request_id=$3',[branch,now.subject,key])).rows[0];
 if(prev){const e=publicEvent(prev);if(e.kind===kind&&e.revision===cmd.revision+1&&e.facts.headSha256===cmd.headSha256)return e;throw new ApiError('PILOT_CHANGED',409,'This request is already linked to another packet.');}
 const r=await current(c,branch),last=await latestStart(c,branch,kind);
 if(r.missing.length||r.headSha256!==cmd.headSha256||(last?.revision??0)!==cmd.revision)throw new ApiError('PILOT_CHANGED',409,'Reopen the five current independent approvals before sealing.');
 if(last?.facts.headSha256===r.headSha256)return last;
 const decisions=pilotAreas.map(area=>{const e=r.states[area]!;return {area,revision:e.revision,sha256:e.sha256,reviewedBy:e.actor,reviewedAt:new Date(e.at).toISOString(),...e.facts};});
 const modes=new Set(decisions.map(d=>d.mode)),mode=modes.size===1?decisions[0]!.mode:'mixed';
 const packet={schema:'roofus-pilot-packet-v1',tenantId:now.tenantId,entityId:now.entityId,branchId:branch,release:activeBuildPhase(),mode,decisions,financialEffect:'none'};
 return recordStart(c,now,branch,kind,cmd.revision,key,{headSha256:r.headSha256,packet,packetSha256:proposalHash(packet)});
});
export const exportPilot=(pool:Pool,ctx:RequestContext,branch:string,rev:number)=>withScope(pool,ctx,async c=>{
 await access(c,ctx,branch);if(!Number.isSafeInteger(rev)||rev<1)throw new ApiError('INVALID_REQUEST',400,'Choose a positive packet edition.');
 const row=(await c.query('SELECT * FROM roof_ops.company_start_event WHERE branch_id=$1 AND kind=$2 AND revision=$3',[branch,kind,rev])).rows[0];if(!row)throw new ApiError('NOT_FOUND',404,'Sealed packet edition unavailable.');
 const e=publicEvent(row),{packet,packetSha256}=e.facts;if(proposalHash(packet)!==packetSha256)throw new ApiError('PILOT_INTEGRITY',503,'The packet hash differs from its sealed contents.');
 for(const d of packet.decisions){const rows=(await c.query('SELECT * FROM roof_ops.company_start_event WHERE branch_id=$1 AND kind=$2 AND revision=ANY($3::int[]) ORDER BY revision',[branch,'pilot_'+d.area,[d.preparedRevision,d.revision]])).rows.map(publicEvent);
 if(rows.length!==2||rows[0]!.sha256!==d.preparedSha256||rows[1]!.sha256!==d.sha256||rows[0]!.actor===rows[1]!.actor)throw new ApiError('PILOT_INTEGRITY',503,'Independent approval evidence is unavailable.');}
 return {revision:e.revision,sha256:packetSha256,contents:stableJSON(packet)};
},true);
