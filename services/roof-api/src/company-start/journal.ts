import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {id,type V} from '../claims/amendment-base.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
const conflict=()=>{throw new ApiError('REVISION_CONFLICT',409,'Reopen the current branch review before saving.');};
export function publicEvent(row:V){if(proposalHash({revision:row.revision,branchId:row.branch_id,kind:row.kind,actor:row.actor,facts:row.facts})!==row.sha256)throw new ApiError('START_INTEGRITY',503,'Branch evidence checksum failed.');return {kind:row.kind,revision:row.revision,actor:row.actor,at:row.created_at,facts:row.facts,sha256:row.sha256};}
export async function latestStart(c:PoolClient,branch:string,kind:string){
 const row=(await c.query('SELECT * FROM roof_ops.company_start_event WHERE branch_id=$1 AND kind=$2 ORDER BY revision DESC LIMIT 1',[branch,kind])).rows[0];return row?publicEvent(row):null;
}
export async function recordStart(c:PoolClient,now:RequestContext,branchId:string,kind:string,expected:number,key:string,facts:V){
 if(!Number.isSafeInteger(expected)||expected<0)throw new ApiError('INVALID_REQUEST',400,'A current branch revision is required.');id(key);
 await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([now.tenantId,now.entityId,branchId,'company-start'])]);
 const replay=(await c.query('SELECT * FROM roof_ops.company_start_event WHERE branch_id=$1 AND actor=$2 AND request_id=$3',[branchId,now.subject,key])).rows[0];
 if(replay){if(replay.kind!==kind||replay.revision!==expected+1||proposalHash(replay.facts)!==proposalHash(facts))return conflict();return publicEvent(replay);}
 const prior=await latestStart(c,branchId,kind);if((prior?.revision??0)!==expected)return conflict();const revision=expected+1;
 const sha=proposalHash({revision,branchId,kind,actor:now.subject,facts});
 return publicEvent((await c.query('INSERT INTO roof_ops.company_start_event(tenant_id,entity_id,branch_id,kind,revision,actor,request_id,facts,sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[now.tenantId,now.entityId,branchId,kind,revision,now.subject,key,facts,sha])).rows[0]);
}
export function branchDate(zone:string,instant:string){
 if(typeof zone!=='string'||zone.length>100||!zone.includes('/')||typeof instant!=='string'||!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(instant))throw new ApiError('INVALID_REQUEST',400,'Choose an IANA timezone and UTC observation.');
 try{return new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(instant));}catch{throw new ApiError('INVALID_REQUEST',400,'Choose a valid timezone and instant.');}
}