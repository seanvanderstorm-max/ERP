import type {Pool} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {withScope} from '../db/scope.js';
import {proposalHash} from '../proposals/presentation.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {requireGrant} from '../auth/context.js';
import {productionAccess,productionMember,productionRow,effectiveProduction} from './service.js';

export async function crewVisits(pool:Pool,ctx:RequestContext,day?:string,cursor?:string){
  productionAccess(ctx);
  if(day!==undefined&&(typeof day!=='string'||!/^20\d\d-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)||cursor!==undefined&&!uuidPattern.test(cursor))
    throw new ApiError('INVALID_REQUEST',400,'Choose a valid work date and schedule page');
  return withScope(pool,ctx,async c=>{
    const rows=(await c.query(`SELECT p.id,p.job_id,j.number AS job_number,crew.data->>'name' AS crew_name,
      v.id AS version_id,v.number,v.snapshot,v.snapshot_sha256,to_char(business.day,'YYYY-MM-DD') AS work_day,visits.slots,existing.id AS report_id,existing.state AS report_state
      FROM roof_ops.production_record p
      JOIN roof_ops.production_version v ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(p.tenant_id,p.entity_id,p.id,p.effective_revision)
      JOIN roof_ops.branch b ON (b.tenant_id,b.entity_id,b.id)=(p.tenant_id,p.entity_id,p.branch_id)
      JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id)=(p.tenant_id,p.entity_id,p.job_id)
      JOIN roof_ops.production_record crew ON (crew.tenant_id,crew.entity_id,crew.id)=(p.tenant_id,p.entity_id,(v.snapshot->>'crewId')::uuid)
      CROSS JOIN LATERAL (SELECT coalesce($1::date,(CURRENT_TIMESTAMP AT TIME ZONE (v.snapshot#>>'{data,timeZone}'))::date) AS day) business
      CROSS JOIN LATERAL (SELECT jsonb_agg(slot||jsonb_build_object('outcome',outcome.data) ORDER BY slot->>'start') AS slots FROM jsonb_array_elements(v.snapshot#>'{data,intervals}') slot
        LEFT JOIN LATERAL (SELECT jsonb_build_object('reason',o.reason,'notes',o.notes,'revision',o.revision) AS data
          FROM roof_ops.crew_visit_outcome o WHERE o.version_id=v.id AND o.visit_start=(slot->>'start')::timestamptz ORDER BY revision DESC LIMIT 1) outcome ON true
        WHERE (slot->>'start')::timestamptz < ((business.day+1)::timestamp AT TIME ZONE (v.snapshot#>>'{data,timeZone}'))
          AND (slot->>'end')::timestamptz > (business.day::timestamp AT TIME ZONE (v.snapshot#>>'{data,timeZone}'))) visits
      LEFT JOIN roof_ops.field_record existing ON $4::boolean AND
        (existing.tenant_id,existing.entity_id,existing.plan_id)=(p.tenant_id,p.entity_id,p.id) AND existing.state<>'voided'
        AND existing.data->>'fieldDate'=to_char(business.day,'YYYY-MM-DD') AND existing.data->>'actualCrewId'=v.snapshot->>'crewId'
      WHERE p.kind='plan' AND v.action='approve' AND v.snapshot->>'state'='approved' AND b.disabled_at IS NULL
        AND p.branch_id=ANY($2::uuid[]) AND ($3::uuid IS NULL OR p.id>$3) AND visits.slots IS NOT NULL
      ORDER BY p.id LIMIT 26`,[day??null,ctx.branchIds,cursor??null,ctx.grants.includes('field:read')])).rows;
    const records=rows.slice(0,25).map(row=>{
      const v=row.snapshot;
      if(proposalHash(v)!==row.snapshot_sha256||v.id!==row.id||v.effectiveRevision!==row.number)throw new ApiError('PRODUCTION_INTEGRITY',503,'Approved visit evidence changed');
      return {planId:row.id,versionId:row.version_id,revision:row.number,jobId:row.job_id,jobNumber:row.job_number,crew:row.crew_name,
        reportId:row.report_id??null,reportState:row.report_state??null,title:v.data.title,day:row.work_day,timeZone:v.data.timeZone,intervals:row.slots,packages:v.data.workPackages.map((w:{key:string;title:string})=>({key:w.key,title:w.title}))};
    });
    return {records,nextCursor:rows.length>25?records.at(-1)!.planId:null};
  },true);
}

export async function visitOutcome(pool:Pool,ctx:RequestContext,planId:string,input:Record<string,unknown>,key:string){
 productionAccess(ctx);requireGrant(ctx,'production:write');exact(input,['versionId','start','revision','reason','notes']);
 const {versionId,start,revision,reason}=input,notes=estimateText(input.notes,1000,true);
 if(typeof versionId!=='string'||!uuidPattern.test(versionId)||typeof start!=='string'||!Number.isSafeInteger(revision)||Number(revision)<0||
    !['weather','access','other','withdrawn'].includes(String(reason))||!key.trim()||key.length>180||key.trim()!==key)throw new ApiError('INVALID_REQUEST',400,'Choose an approved visit, cause and explanation');
 const hash=proposalHash({planId,versionId,start,revision,reason,notes});
 return withScope(pool,ctx,async c=>{
   const now=await productionMember(c,ctx,'production:write');
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
   const root=await productionRow(c,now,planId,true);requireGrant(now,'production:write',root.branchId);
   const replay=(await c.query('SELECT request_hash,revision FROM roof_ops.crew_visit_outcome WHERE actor_id=$1 AND command_key=$2',[ctx.subject,key])).rows[0];
   if(replay){if(replay.request_hash!==hash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Request key already used');return {revision:replay.revision};}
   const plan=await effectiveProduction(c,root),version=(await c.query('SELECT record_id,number FROM roof_ops.production_version WHERE id=$1',[versionId])).rows[0];
   const slot=plan?.data.intervals.find((s:{start:string})=>s.start===start);
   if(!plan||plan.state!=='approved'||version?.record_id!==planId||version?.number!==plan.revision||!slot||Date.parse(slot.end)>Date.now())
     throw new ApiError('VISIT_UNAVAILABLE',409,'Choose a completed time window on the currently approved schedule');
   const last=(await c.query('SELECT revision,reason FROM roof_ops.crew_visit_outcome WHERE version_id=$1 AND visit_start=$2 ORDER BY revision DESC LIMIT 1',[versionId,start])).rows[0];
   if((last?.revision??0)!==revision||!!(last&&last.reason!=='withdrawn')!==(reason==='withdrawn'))throw new ApiError('VISIT_CHANGED',409,'Refresh the visit to review the current outcome');
   if(reason!=='withdrawn'){
     const actual=await c.query(`SELECT 1 FROM roof_ops.field_record f JOIN roof_ops.field_version v ON
       (v.tenant_id,v.entity_id,v.record_id,v.number)=(f.tenant_id,f.entity_id,f.id,f.effective_revision)
       CROSS JOIN LATERAL jsonb_array_elements(v.snapshot#>'{data,actualIntervals}') i
       WHERE f.plan_id=$1 AND v.snapshot#>>'{data,actualCrewId}'=$2 AND v.action='accept'
         AND (i->>'start')::timestamptz<$4::timestamptz AND coalesce((i->>'end')::timestamptz,'infinity')>$3::timestamptz LIMIT 1`,[planId,plan.crewId,start,slot.end]);
     if(actual.rowCount)throw new ApiError('VISIT_ATTENDED',409,'Accepted crew attendance overlaps this visit');
   }
   const next=Number(revision)+1;
   await c.query(`INSERT INTO roof_ops.crew_visit_outcome(tenant_id,entity_id,plan_id,version_id,visit_start,visit_end,revision,reason,notes,actor_id,command_key,request_hash)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[ctx.tenantId,ctx.entityId,planId,versionId,start,slot.end,next,reason,notes,ctx.subject,key,hash]);
   return {revision:next};
 });
}
