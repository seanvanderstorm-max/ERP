import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {proposalHash} from '../proposals/presentation.js';
import {choice,pageLimit,readReportCursor,reportCursor} from '../roof-sections/paging.js';
import {dispatchBranches} from '../service-tickets/dispatch.js';
import {verifiedTicketHistory} from '../service-tickets/http.js';
import {billingPosition,queueFieldKinds,queueFilters} from './position.js';
import {reportQuery} from './position-http.js';
import {commercialAccess,integrity,verifiedCommercialHistory} from './records.js';

type Row=Record<string,any>;
function groupByTicket(rows:Row[]){
  const map=new Map<string,Row[]>();
  for(const row of rows){
    const group=map.get(row.ticket_id);
    if(group)group.push(row);else map.set(row.ticket_id,[row]);
  }
  return map;
}
async function projectBatch(c:PoolClient,ctx:RequestContext,tickets:Row[]){
  const params=[ctx.tenantId,ctx.entityId,tickets.map(t=>t.ticket_id)];
  const byTicket='WHERE tenant_id=$1 AND entity_id=$2 AND ticket_id=ANY($3::uuid[]) ORDER BY ticket_id,revision';
  const publicRows=groupByTicket((await c.query('SELECT * FROM roof_ops.service_ticket_event '+byTicket,params)).rows);
  const privateRows=groupByTicket((await c.query('SELECT * FROM roof_ops.service_commercial_event '+byTicket,params)).rows);
  return tickets.map(t=>{
    const field=verifiedTicketHistory(t.ticket_id,publicRows.get(t.ticket_id)??[]),first=field[0],head=field.at(-1);
    if(!first||!head||first.kind!=='intake'||head.status!==t.status||field.some(e=>e.jobId!==t.job_id))return integrity();
    const commercial=verifiedCommercialHistory(privateRows.get(t.ticket_id)??[],t.ticket_id,t.job_id,field),last=commercial.at(-1);
    const heads={ticketRevision:head.revision,ticketSha256:head.sha256,revision:last?.revision??0,latestSha256:last?.sha256??null};
    const {report}=billingPosition(t.job_id,t.ticket_id,[...field,...commercial],heads);
    return {...report,jobNumber:t.job_number,ticketNumber:t.number,subject:first.values.subject,branchId:t.branch_id,status:head.status};
  });
}

export function registerServiceCommercialQueue(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/service-commercial-queue',{preHandler:guard},async(req,reply)=>{
    const ctx=context(req),q=reportQuery(req.query,['status','filter','limit','cursor']);
    const status=choice(q.status,['all','open','closed']),filter=choice(q.filter,queueFilters),limit=pageLimit(q.limit);
    const result=await withScope(pool,ctx,async c=>{
      await commercialAccess(c,ctx);
      const branches=await dispatchBranches(c,ctx);
      const scope=proposalHash({report:'service-commercial-queue-v1',member:ctx.subject,tenant:ctx.tenantId,entity:ctx.entityId,branches,status,filter,limit});
      let after=readReportCursor(q.cursor,scope,/^ticket$/)?.id??null;
      const items:Awaited<ReturnType<typeof projectBatch>>=[];
      // Keyset through all authorized candidates. Rare flags may occur beyond many pages of field evidence.
      const batchSize=128;
      while(items.length<=limit){
        const {rows}=await c.query(`SELECT t.id AS ticket_id,t.number,t.branch_id,t.job_id,j.number AS job_number,h.status
          FROM roof_ops.service_ticket t JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id,j.property_id)=
            (t.tenant_id,t.entity_id,t.job_id,t.branch_id,t.customer_id,t.property_id) AND j.state<>'archived'
          CROSS JOIN LATERAL (SELECT e.event->>'status' AS status FROM roof_ops.service_ticket_event e
            WHERE (e.tenant_id,e.entity_id,e.ticket_id)=(t.tenant_id,t.entity_id,t.id) ORDER BY revision DESC LIMIT 1) h
          WHERE t.tenant_id=$1 AND t.entity_id=$2 AND t.branch_id=ANY($3::uuid[]) AND ($4::uuid IS NULL OR t.id>$4)
            AND ($5::text='all' OR h.status=$5) AND (
              EXISTS (SELECT 1 FROM roof_ops.service_commercial_event ce WHERE (ce.tenant_id,ce.entity_id,ce.ticket_id)=(t.tenant_id,t.entity_id,t.id)) OR
              EXISTS (SELECT 1 FROM roof_ops.service_ticket_event fe WHERE (fe.tenant_id,fe.entity_id,fe.ticket_id)=(t.tenant_id,t.entity_id,t.id) AND fe.kind=ANY($6::text[])))
          ORDER BY t.id LIMIT $7`,[ctx.tenantId,ctx.entityId,branches,after,status,queueFieldKinds,batchSize]);
        if(rows.length===0)break;
        for(const row of await projectBatch(c,ctx,rows)){
          if(filter==='all'||row.flags.includes(filter))items.push(row);
          if(items.length>limit)break;
        }
        if(rows.length<batchSize)break;
        after=String(rows.at(-1)!.ticket_id);
      }
      const page=items.slice(0,limit);
      return {items:page,nextCursor:items.length>limit?reportCursor(scope,'ticket',page.at(-1)!.ticketId):null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
