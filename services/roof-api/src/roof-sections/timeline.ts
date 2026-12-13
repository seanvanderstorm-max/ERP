import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {jobFor} from '../service-tickets/http.js';
import {sectionForms} from './forms.js';
import {getSection,sectionEvent} from './register.js';
import {choice,invalidReport,pageLimit,readReportCursor,reportCursor,reportId} from './paging.js';

export function registerSectionTimeline(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const base='/v1/jobs/:jobId/roof-sections',opts={preHandler:guard};
  app.get(base+'/timeline',opts,async req=>{
    const {jobId}=req.params as {jobId:string},ctx=context(req),q=req.query as Record<string,unknown>;
    if(Object.keys(q).some(k=>!['kind','sectionId','limit','cursor'].includes(k)))return invalidReport('Unknown timeline filter.');
    const kind=choice(q.kind,['all',...sectionForms.map(f=>f.kind)]),limit=pageLimit(q.limit),sectionId=q.sectionId===undefined?null:reportId(q.sectionId);
    return withScope(pool,ctx,async c=>{
      const job=await jobFor(c,ctx,reportId(jobId),false,true);
      if(sectionId)await getSection(c,job,sectionId);
      const scope=proposalHash({report:'roof-section-timeline',member:ctx.subject,tenant:ctx.tenantId,entity:ctx.entityId,
        branch:job.branch_id,property:job.property_id,customer:job.customer_id,job:job.id,sectionId,kind,limit});
      const cursor=readReportCursor(q.cursor,scope,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      const {rows}=await c.query(`SELECT e.*,s.name AS section_name,s.number AS section_number,j.number AS source_number
        FROM roof_ops.roof_section_event e
        JOIN roof_ops.roof_section s ON (s.tenant_id,s.entity_id,s.id)=(e.tenant_id,e.entity_id,e.section_id)
        JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id)=(e.tenant_id,e.entity_id,e.job_id)
        WHERE e.tenant_id=$1 AND e.entity_id=$2 AND e.branch_id=$3 AND e.customer_id=$4 AND e.property_id=$5
        AND ($6::uuid IS NULL OR e.section_id=$6) AND ($7='all' OR e.kind=$7)
        AND ($8::text IS NULL OR (e.event->>'createdAt',e.id)<($8,$9::uuid))
        ORDER BY e.event->>'createdAt' DESC,e.id DESC LIMIT $10`,
        [ctx.tenantId,ctx.entityId,job.branch_id,job.customer_id,job.property_id,sectionId,kind,cursor?.order??null,cursor?.id??null,limit+1]);
      const items=rows.slice(0,limit).map(r=>({sectionId:r.section_id,sectionNumber:r.section_number,sectionName:r.section_name,
        branchId:r.branch_id,propertyId:r.property_id,sourceJobId:r.job_id,sourceJobNumber:r.source_number,event:sectionEvent(r)}));
      const last=items.at(-1);
      return {items,nextCursor:rows.length>limit&&last?reportCursor(scope,last.event.createdAt,last.event.id):null};
    },true);
  });
  app.get(base+'/:sectionId/events/:eventId',opts,async req=>{
    const p=req.params as {jobId:string;sectionId:string;eventId:string},ctx=context(req),q=req.query as Record<string,unknown>;
    if(Object.keys(q).some(k=>k!=='expectedSha256')||q.expectedSha256!==undefined&&
      (typeof q.expectedSha256!=='string'||!/^[a-f0-9]{64}$/.test(q.expectedSha256)))return invalidReport('Invalid event checksum.');
    return withScope(pool,ctx,async c=>{
      const job=await jobFor(c,ctx,reportId(p.jobId),false,true),section=await getSection(c,job,reportId(p.sectionId));
      const {rows}=await c.query('SELECT * FROM roof_ops.roof_section_event WHERE section_id=$1 AND id=$2',[section.id,reportId(p.eventId)]);
      if(!rows.length)throw new ApiError('NOT_FOUND',404,'Section entry not found.');
      const event=sectionEvent(rows[0]);
      if(q.expectedSha256!==undefined&&event.sha256!==q.expectedSha256)throw new ApiError('SECTION_ENTRY_CHANGED',409,'Refresh the report and review the source entry again.');
      return {section,event};
    },true);
  });
}
