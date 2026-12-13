import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {fieldAccess} from '../field/service.js';

export async function crewReliability(pool:Pool,ctx:RequestContext,week:string){
 fieldAccess(ctx);
 if(typeof week!=='string'||!/^20\d\d-\d\d-\d\d$/.test(week)||!Number.isFinite(Date.parse(week))||new Date(week).toISOString().slice(0,10)!==week)
   throw new ApiError('INVALID_REQUEST',400,'Choose the first work date of the review');
 return withScope(pool,ctx,async c=>{
   const rows=(await c.query(`WITH history AS (
    SELECT p.id,p.effective_revision,v.id AS version_id,v.number,v.snapshot->>'crewId' AS crew,
     (slot->>'start')::timestamptz AS start_at,(slot->>'end')::timestamptz AS end_at,
     ending.snapshot->>'state' AS final_state,
     ending.snapshot#>'{data,intervals}' AS final_slots,ending.snapshot->>'crewId' AS final_crew
    FROM roof_ops.production_record p JOIN roof_ops.branch b ON (p.tenant_id,p.entity_id,p.branch_id)=(b.tenant_id,b.entity_id,b.id)
    JOIN roof_ops.production_version v ON (v.tenant_id,v.entity_id,v.record_id)=(p.tenant_id,p.entity_id,p.id)
    JOIN roof_ops.production_version ending ON (ending.tenant_id,ending.entity_id,ending.record_id,ending.number)=(p.tenant_id,p.entity_id,p.id,p.effective_revision)
    CROSS JOIN LATERAL jsonb_array_elements(v.snapshot#>'{data,intervals}') slot
    WHERE p.kind='plan' AND b.disabled_at IS NULL AND p.branch_id=ANY($2::uuid[]) AND v.action='approve' AND v.snapshot->>'state'='approved'
    AND (((slot->>'start')::timestamptz AT TIME ZONE (v.snapshot#>>'{data,timeZone}'))::date BETWEEN $1::date AND $1::date+6)
   ), slots AS (
    SELECT DISTINCT ON(id,crew,start_at,end_at) * FROM history ORDER BY id,crew,start_at,end_at,number DESC
   ), categorized AS (
    SELECT CASE
     WHEN attended.ok AND missed.reason IS NOT NULL AND missed.reason<>'withdrawn' THEN 'needsReview'
     WHEN attended.ok THEN 'attended'
     WHEN missed.reason IS NOT NULL AND missed.reason<>'withdrawn' THEN 'missed'
     WHEN transition.state='cancelled' THEN 'cancelled'
     WHEN s.final_crew<>s.crew OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.final_slots) x
        WHERE (x->>'start')::timestamptz=s.start_at AND (x->>'end')::timestamptz=s.end_at) THEN 'rescheduled'
     WHEN s.end_at>CURRENT_TIMESTAMP THEN 'upcoming' ELSE 'unreported' END AS status
    FROM slots s
    LEFT JOIN LATERAL (SELECT v.snapshot->>'state' AS state FROM roof_ops.production_version v
      WHERE v.record_id=s.id AND v.number>s.number AND v.action='approve' ORDER BY v.number LIMIT 1) transition ON true
    CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM roof_ops.field_record f JOIN roof_ops.field_version v ON
      (v.tenant_id,v.entity_id,v.record_id,v.number)=(f.tenant_id,f.entity_id,f.id,f.effective_revision)
      CROSS JOIN LATERAL jsonb_array_elements(v.snapshot#>'{data,actualIntervals}') a WHERE f.plan_id=s.id AND v.action='accept'
      AND v.snapshot#>>'{data,actualCrewId}'=s.crew AND (a->>'start')::timestamptz<s.end_at
      AND coalesce((a->>'end')::timestamptz,(a->>'start')::timestamptz)>s.start_at) AS ok) attended
    LEFT JOIN LATERAL (SELECT o.reason FROM roof_ops.crew_visit_outcome o JOIN history h ON h.version_id=o.version_id AND h.start_at=o.visit_start
      WHERE h.id=s.id AND h.crew=s.crew AND h.start_at=s.start_at AND h.end_at=s.end_at ORDER BY h.number DESC,o.revision DESC LIMIT 1) missed ON true
   ) SELECT status,count(*)::int AS count FROM categorized GROUP BY status`,[week,ctx.branchIds])).rows;
   const counts={attended:0,missed:0,unreported:0,needsReview:0,cancelled:0,rescheduled:0,upcoming:0};
   for(const row of rows)counts[row.status as keyof typeof counts]=row.count;
   const eligible=counts.attended+counts.missed+counts.unreported+counts.needsReview;
   return {week,counts,total:Object.values(counts).reduce((a,b)=>a+b,0),eligible,rate:eligible?counts.attended/eligible:null};
 },true);
}
