import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay,isoDate} from '../supplements/package-submissions.js';
import {dispatchBranches} from '../service-tickets/dispatch.js';
import {sectionEvent,type Row} from './register.js';
import {choice,invalidReport,pageLimit,readReportCursor,reportCursor} from './paging.js';

// All source and successor events use the section's tenant, entity and immutable section ID.
// A booked visit stays attached to its own agreement version across subsequent renewals.
const sameSection='n.tenant_id=e.tenant_id AND n.entity_id=e.entity_id AND n.section_id=e.section_id';
const outstanding=`SELECT e.id AS obligation_id,e.section_id,e.branch_id,e.property_id,e.customer_id,
    e.tenant_id,e.entity_id,e.kind AS root_kind,e.job_id AS original_job,
    CASE e.kind WHEN 'visit_due' THEN 'visit' WHEN 'visit_followup' THEN 'followup'
      WHEN 'drainage_service' THEN 'drainage' ELSE 'condition' END AS kind,
    COALESCE(rebook.id,e.id) AS source_id,COALESCE(rebook.job_id,e.job_id) AS source_job,
    COALESCE(rebook.event#>>'{values,dueOn}',e.event#>>'{values,dueOn}',e.event#>>'{values,nextOn}') AS due_on
  FROM roof_ops.roof_section_event e
  LEFT JOIN LATERAL (SELECT n.id,n.job_id,n.event FROM roof_ops.roof_section_event n
    WHERE e.kind='visit_due' AND ${sameSection} AND n.kind='visit_rebook' AND n.event#>>'{values,visit}'=e.id::text
    ORDER BY n.revision DESC LIMIT 1) rebook ON true
  WHERE e.tenant_id=$1 AND e.entity_id=$2 AND e.branch_id=ANY($3::uuid[])
    AND e.kind IN ('visit_due','visit_followup','drainage_service','condition_review')
    AND NOT EXISTS (SELECT 1 FROM roof_ops.roof_section_event n WHERE ${sameSection} AND n.kind='retire')
    AND (e.kind<>'visit_due' OR EXISTS (SELECT 1 FROM roof_ops.roof_section_event version
      WHERE (version.tenant_id,version.entity_id,version.section_id)=(e.tenant_id,e.entity_id,e.section_id)
        AND version.id=(e.event#>>'{values,version}')::uuid AND version.kind IN ('agreement_start','agreement_change','agreement_renew')
        AND NOT EXISTS (SELECT 1 FROM roof_ops.roof_section_event n WHERE ${sameSection} AND n.kind='agreement_end'
          AND n.event#>>'{values,agreement}'=version.event#>>'{values,agreement}')))
    AND (e.kind<>'visit_due' OR NOT EXISTS (SELECT 1 FROM roof_ops.roof_section_event n WHERE ${sameSection}
      AND n.kind IN ('visit_done','visit_missed') AND n.event#>>'{values,visit}'=e.id::text))
    AND (e.kind<>'visit_followup' OR NOT EXISTS (SELECT 1 FROM roof_ops.roof_section_event n WHERE ${sameSection}
      AND n.kind='followup_close' AND n.event#>>'{values,followup}'=e.id::text))
    AND (e.kind<>'condition_review' OR NOT EXISTS (SELECT 1 FROM roof_ops.roof_section_event n WHERE ${sameSection}
      AND n.kind='condition_review' AND (n.event#>>'{values,reviewedOn}',n.revision)>(e.event#>>'{values,reviewedOn}',e.revision)))
    AND (e.kind<>'drainage_service' OR NOT EXISTS (SELECT 1 FROM roof_ops.roof_section_event n WHERE ${sameSection}
      AND n.kind='drainage_service' AND (n.event#>>'{values,servicedOn}',n.revision)>(e.event#>>'{values,servicedOn}',e.revision)
      AND n.event#>>'{values,component}'=e.event#>>'{values,component}'
      AND lower(btrim(n.event#>>'{values,location}'))=lower(btrim(e.event#>>'{values,location}'))))`;

const queue=`WITH outstanding AS (${outstanding}), page AS (
  SELECT * FROM outstanding WHERE due_on IS NOT NULL AND ($4='all' OR kind=$4)
    AND ($5='all' OR ($5='overdue' AND due_on<$6) OR ($5='today' AND due_on=$6) OR ($5='upcoming' AND due_on>$6))
    AND ($7::text IS NULL OR (due_on,obligation_id)>($7,$8::uuid))
    ORDER BY due_on,obligation_id LIMIT $9)
  SELECT p.*,s.name,s.number AS section_number,j.number AS source_number,
    to_jsonb(o) AS origin,to_jsonb(a) AS source_entry,coalesce(v.id,j.id) AS view_job_id,coalesce(v.number,j.number) AS view_number,
    (v.id IS NULL AND j.state='archived') AS archived
  FROM page p
  JOIN roof_ops.roof_section_event o ON (o.tenant_id,o.entity_id,o.id)=(p.tenant_id,p.entity_id,p.obligation_id)
  JOIN roof_ops.roof_section_event a ON (a.tenant_id,a.entity_id,a.id)=(p.tenant_id,p.entity_id,p.source_id)
  JOIN roof_ops.roof_section s ON (s.tenant_id,s.entity_id,s.id)=(p.tenant_id,p.entity_id,p.section_id)
  JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id)=(p.tenant_id,p.entity_id,p.source_job)
  LEFT JOIN LATERAL (SELECT alt.id,alt.number FROM roof_ops.job alt WHERE j.state='archived'
    AND (alt.tenant_id,alt.entity_id,alt.branch_id,alt.customer_id,alt.property_id)=(p.tenant_id,p.entity_id,p.branch_id,p.customer_id,p.property_id)
    AND alt.state<>'archived' ORDER BY alt.id LIMIT 1) v ON true
  ORDER BY p.due_on,p.obligation_id`;

function item(row:Row,asOf:string){
  const original=sectionEvent(row.origin),source=sectionEvent(row.source_entry),values=original.values;
  const expectedDue=source.values.dueOn??source.values.nextOn;
  if(row.due_on!==expectedDue||original.id!==row.obligation_id||source.id!==row.source_id||source.sectionId!==original.sectionId||
    source.sectionId!==row.section_id||source.jobId!==row.source_job||(source.id!==original.id&&(source.kind!=='visit_rebook'||source.values.visit!==original.id)))
    throw new ApiError('ROOF_SECTION_INTEGRITY',503,'The maintenance obligation could not be verified.');
  const descriptions:Record<string,string|number|undefined>={visit:values.scope,followup:values.action,condition:values.condition,drainage:values.component+' · '+values.location};
  const summary=descriptions[row.kind];
  if(typeof summary!=='string'||!summary.trim())throw new ApiError('ROOF_SECTION_INTEGRITY',503,'Missing maintenance obligation description.');
  return {kind:row.kind,dueOn:row.due_on,originalDueOn:values.dueOn??values.nextOn,dueStatus:row.due_on<asOf?'overdue':row.due_on===asOf?'today':'upcoming',
    owner:values.owner??null,summary,sectionId:row.section_id,sectionName:row.name,sectionNumber:row.section_number,
    propertyId:row.property_id,branchId:row.branch_id,sourceJobId:row.source_job,sourceJobNumber:row.source_number,viewJobId:row.view_job_id,
    viewJobNumber:row.view_number,viewJobArchived:row.archived,sourceEventId:source.id,sourceSha256:source.sha256,obligationId:original.id,
    agreementVersionId:row.kind==='visit'?values.version:null};
}
export async function allowedRoofReportBranches(c:PoolClient,ctx:RequestContext){
  requireGrant(ctx,'properties:read');
  const branches=await dispatchBranches(c,ctx);
  const member=await c.query("SELECT 1 FROM roof_ops.identity_member WHERE id=$1 AND tenant_id=$2 AND entity_id=$3 AND disabled_at IS NULL AND 'properties:read'=ANY(grants)",
    [ctx.subject,ctx.tenantId,ctx.entityId]);
  if(!member.rowCount)throw new ApiError('FORBIDDEN',403,'Current property access is required.');
  return branches;
}
export function registerMaintenanceObligations(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/roof-maintenance-obligations',{preHandler:guard},async req=>{
    const q=req.query as Record<string,unknown>,ctx=context(req);
    if(Object.keys(q).some(k=>!['asOf','kind','due','limit','cursor'].includes(k)))return invalidReport('Unknown maintenance queue filter.');
    const asOf=q.asOf===undefined?calendarDay(new Date().toISOString(),'America/Chicago'):isoDate(q.asOf);
    const kind=choice(q.kind,['all','visit','followup','drainage','condition']),due=choice(q.due,['all','overdue','today','upcoming']),limit=pageLimit(q.limit);
    return withScope(pool,ctx,async c=>{
      const branches=await allowedRoofReportBranches(c,ctx),scope=proposalHash({queue:'roof-maintenance',member:ctx.subject,tenant:ctx.tenantId,entity:ctx.entityId,branches,asOf,kind,due,limit});
      const cursor=readReportCursor(q.cursor,scope,/^\d{4}-\d{2}-\d{2}$/);
      const {rows}=await c.query(queue,[ctx.tenantId,ctx.entityId,branches,kind,due,asOf,cursor?.order??null,cursor?.id??null,limit+1]);
      const items=rows.slice(0,limit).map(r=>item(r,asOf)),last=items.at(-1);
      return {asOf,items,nextCursor:rows.length>limit&&last?reportCursor(scope,last.dueOn,last.obligationId):null};
    },true);
  });
}
