import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay,isoDate} from '../supplements/package-submissions.js';
import type {ServiceEvent} from './forms.js';
import {eventOf} from './http.js';
import {scheduledVisitKinds} from './schedule.js';

type Q=Record<string,unknown>;
type Row=Record<string,any>;
type Position={date:string|null;ticketId:string};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('SERVICE_DISPATCH_INTEGRITY',503,'The service dispatch record could not be verified.');};
function option(v:unknown,choices:string[],fallback:string){
  if(v===undefined)return fallback;
  if(typeof v!=='string'||!choices.includes(v))return invalid('Invalid service dispatch filter.');
  return v;
}
export function dispatchFilters(q:Q){
  if(Object.keys(q).some(k=>!['status','priority','hold','due','asOf','limit','cursor'].includes(k)))return invalid('Unknown service dispatch filter.');
  const limit=q.limit??'25';
  if(typeof limit!=='string'||!/^[1-9]\d{0,2}$/.test(limit)||Number(limit)>100)return invalid('Page size must be from 1 to 100.');
  return {status:option(q.status,['open','closed','all'],'open'),priority:option(q.priority,['urgent','routine','all'],'all'),
    hold:option(q.hold,['held','clear','all'],'all'),due:option(q.due,['overdue','today','upcoming','undated','all'],'all'),
    asOf:q.asOf===undefined?calendarDay(new Date().toISOString(),'America/Chicago'):isoDate(q.asOf),limit:Number(limit)};
}
export async function dispatchBranches(c:PoolClient,ctx:RequestContext){
  requireGrant(ctx,'jobs:read');
  const member=uuidPattern.test(ctx.subject)&&(await c.query(`SELECT branch_ids,grants FROM roof_ops.identity_member
    WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND disabled_at IS NULL`,[ctx.tenantId,ctx.entityId,ctx.subject])).rows[0];
  if(!member||!member.grants.includes('jobs:read'))throw new ApiError('FORBIDDEN',403,'Current job access required.');
  const ids=ctx.branchIds.filter(b=>member.branch_ids.includes(b));
  return (await c.query(`SELECT id FROM roof_ops.branch WHERE tenant_id=$1 AND entity_id=$2
    AND id=ANY($3::uuid[]) AND disabled_at IS NULL ORDER BY id`,[ctx.tenantId,ctx.entityId,ids])).rows.map(r=>r.id as string);
}

// Each candidate kind uses one indexed seek on the same ticket. The final sort
// compares just those latest observations, including when an undated callback clears a due date.
function latest(alias:string,kinds:string[],filter=''){
  const choices=kinds.map(k=>"('"+k+"')").join(',');
  return `LEFT JOIN LATERAL (SELECT hit.* FROM (VALUES ${choices}) AS wanted(kind)
    CROSS JOIN LATERAL (SELECT e.id,e.revision,e.kind,e.event,e.sha256 FROM roof_ops.service_ticket_event e
      WHERE (e.tenant_id,e.entity_id,e.ticket_id,e.kind)=(t.tenant_id,t.entity_id,t.id,wanted.kind) ${filter}
      ORDER BY e.revision DESC LIMIT 1) hit ORDER BY hit.revision DESC LIMIT 1) ${alias} ON true`;
}
// Shared live snapshot for office queue and scoped reporting. $1/$2/$3 are tenant/entity/active branches.
export const dispatchProjection=`SELECT t.id AS ticket_id,t.number AS ticket_number,t.branch_id,j.id AS job_id,j.number AS job_number,j.name AS job_name,
  i.event#>>'{values,subject}' AS subject,h.event->>'status' AS status,
  lower(coalesce(p.event#>>'{values,priority}',i.event#>>'{values,priority}')) AS priority,
  a.event#>>'{values,technician}' AS assignee,
  (h.event->>'status'='open' AND coalesce(w.kind='weather_hold',false)) AS on_hold,
  CASE WHEN h.event->>'status'='open' THEN CASE WHEN w.kind='weather_hold' THEN w.event#>>'{values,checkOn}'
    ELSE f.event#>>'{values,followUpOn}' END END AS due_on,
  CASE WHEN h.event->>'status'='open' THEN CASE WHEN w.kind='weather_hold' THEN
    CASE WHEN w.event#>>'{values,checkOn}' IS NOT NULL THEN w.kind END
    WHEN f.event#>>'{values,followUpOn}' IS NOT NULL THEN f.kind END END AS due_source,
  v.event#>>'{values,visitOn}' AS visit_on,v.kind AS visit_source,v.event#>>'{values,window}' AS visit_window,m.event#>>'{values,dueOn}' AS maintenance_on,
  h.revision,h.sha256,h.id AS head_id,i.id AS intake_id,p.id AS triage_id,w.id AS weather_id,f.id AS follow_up_id,
  a.id AS assignment_id,v.id AS visit_id,m.id AS maintenance_id
  FROM roof_ops.service_ticket t
  JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id,j.property_id)=
    (t.tenant_id,t.entity_id,t.job_id,t.branch_id,t.customer_id,t.property_id) AND j.state<>'archived'
  JOIN roof_ops.service_ticket_event i ON (i.tenant_id,i.entity_id,i.ticket_id,i.revision)=(t.tenant_id,t.entity_id,t.id,1)
  CROSS JOIN LATERAL (SELECT e.id,e.revision,e.event,e.sha256 FROM roof_ops.service_ticket_event e
    WHERE (e.tenant_id,e.entity_id,e.ticket_id)=(t.tenant_id,t.entity_id,t.id) ORDER BY e.revision DESC LIMIT 1) h
  ${latest('p',['triage'])}
  ${latest('a',['assignment'])}
  ${latest('w',['weather_hold','weather_release'])}
  ${latest('f',['intake','callback','reopen'])}
  ${latest('v',scheduledVisitKinds,"AND e.event#>>'{values,visitOn}' IS NOT NULL")}
  ${latest('m',['maintenance'])}
  WHERE t.tenant_id=$1 AND t.entity_id=$2 AND t.branch_id=ANY($3::uuid[])`;
// Bind the same filter semantics for a queue page or an aggregate. Only the
// parameter positions differ between queries; all filter values stay bound.
export function dispatchFilterPredicate(firstParameter:number,dateParameter:number){
  const status='$'+firstParameter,priority='$'+(firstParameter+1),hold='$'+(firstParameter+2),due='$'+(firstParameter+3),asOf='$'+dateParameter;
  return `(${status}::text='all' OR status=${status}) AND (${priority}::text='all' OR priority=${priority})
    AND (${hold}::text='all' OR on_hold=(${hold}='held'))
    AND (${due}::text='all' OR (status='open' AND ((${due}='undated' AND due_on IS NULL) OR (${due}='overdue' AND due_on<${asOf}::text)
      OR (${due}='today' AND due_on=${asOf}::text) OR (${due}='upcoming' AND due_on>${asOf}::text))))`;
}
const dispatchPredicates=dispatchFilterPredicate(4,8);
export function dispatchParameters(ctx:RequestContext,branches:string[],f:ReturnType<typeof dispatchFilters>){
  return [ctx.tenantId,ctx.entityId,branches,f.status,f.priority,f.hold,f.due,f.asOf];
}
function encode(scope:string,p:Position){
  return Buffer.from(JSON.stringify([1,scope,p.date,p.ticketId]),'utf8').toString('base64url');
}
function decode(token:unknown,scope:string):Position|null{
  if(token===undefined)return null;
  if(typeof token!=='string'||token.length>320||!/^[-_A-Za-z0-9]+$/.test(token))return invalid('Invalid dispatch cursor.');
  try{
    const a=JSON.parse(Buffer.from(token,'base64url').toString('utf8'));
    if(!Array.isArray(a)||a.length!==4||a[0]!==1||a[1]!==scope||typeof a[3]!=='string'||!uuidPattern.test(a[3]))throw Error();
    const pos={date:a[2]===null?null:isoDate(a[2]),ticketId:a[3].toLowerCase()};
    if(encode(scope,pos)!==token)throw Error();
    return pos;
  }catch{return invalid('This cursor does not match the dispatch scope or filters.');}
}
const pinned=['head_id','intake_id','triage_id','assignment_id','weather_id','follow_up_id','visit_id','maintenance_id'];
async function pageSources(c:PoolClient,ctx:RequestContext,page:Row[]){
  const ids=[...new Set(page.flatMap(r=>pinned.map(key=>r[key]).filter(Boolean)))];
  if(!ids.length)return new Map<string,ServiceEvent>();
  const {rows}=await c.query('SELECT * FROM roof_ops.service_ticket_event WHERE tenant_id=$1 AND entity_id=$2 AND id=ANY($3::uuid[])',[ctx.tenantId,ctx.entityId,ids]);
  if(rows.length!==ids.length)return corrupt();
  return new Map(rows.map(row=>[row.id as string,eventOf(row)]));
}
function rowItem(row:Row,sources:Map<string,ServiceEvent>){
  for(const k of pinned){
    if(!row[k])continue;
    const e=sources.get(row[k]);
    if(!e||e.ticketId!==row.ticket_id||e.jobId!==row.job_id||e.revision>row.revision)return corrupt();
  }
  if(!['urgent','routine'].includes(row.priority)||!['open','closed'].includes(row.status)||!row.subject||sources.get(row.intake_id)?.kind!=='intake'||
    sources.get(row.head_id)?.sha256!==row.sha256||sources.get(row.head_id)?.revision!==row.revision)return corrupt();
  return {jobId:row.job_id,jobNumber:row.job_number,jobName:row.job_name,branchId:row.branch_id,ticketId:row.ticket_id,ticketNumber:row.ticket_number,
    subject:row.subject,status:row.status,effectivePriority:row.priority,assignee:row.assignee,onHold:row.on_hold,dueOn:row.due_on,
    dueSource:row.due_source,visitOn:row.visit_on,visitWindow:row.visit_window,visitSource:row.visit_source,maintenanceOn:row.maintenance_on,
    revision:row.revision,latestSha256:row.sha256};
}

async function dispatchPage(pool:Pool,ctx:RequestContext,q:Q,term?:string){
    return withScope(pool,ctx,async c=>{
      const branches=await dispatchBranches(c,ctx),f=dispatchFilters(q);
      const parameters=dispatchParameters(ctx,branches,f);
      const scope=proposalHash({member:ctx.subject,parameters,limit:f.limit,...(term?{term}:{})});
      const cursor=decode(q.cursor,scope);
      // Search literal text in visible row fields. A numbered lookup (#12) is exact across the selected jobs.
      const search=!term?'':/^#[0-9]+$/.test(term)?"AND '#' || ticket_number::text=$12":
        'AND (strpos(lower(subject),lower($12))>0 OR strpos(lower(job_name),lower($12))>0 OR strpos(lower(job_number),lower($12))>0)';
      const {rows}=await c.query(`WITH projected AS (${dispatchProjection}) SELECT * FROM projected WHERE ${dispatchPredicates}
        ${search}
        AND ($10::uuid IS NULL OR ($9::text IS NULL AND due_on IS NULL AND ticket_id>$10)
          OR ($9::text IS NOT NULL AND (due_on IS NULL OR (due_on,ticket_id)>($9::text,$10::uuid))))
        ORDER BY due_on ASC NULLS LAST,ticket_id LIMIT $11`,[...parameters,cursor?.date??null,cursor?.ticketId??null,f.limit+1,...(term?[term]:[])]);
      const page=rows.slice(0,f.limit),sources=await pageSources(c,ctx,page);
      const items=page.map(row=>rowItem(row,sources)),last=items.at(-1);
      return {asOf:f.asOf,items,nextCursor:rows.length>f.limit&&last?encode(scope,{date:last.dueOn,ticketId:last.ticketId}):null};
    },true);
}

export function registerServiceDispatch(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/service-dispatch',{preHandler:guard},async(req,reply)=>{
    const result=await dispatchPage(pool,context(req),req.query as Q);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post('/v1/service-dispatch/search',{preHandler:guard,bodyLimit:2048},async(req,reply)=>{
    if(Object.keys(req.query as object).length||!req.body||typeof req.body!=='object'||Array.isArray(req.body))return invalid('Use the dispatch search form.');
    const {q,...filters}=req.body as Q;
    if(typeof q!=='string'||!q.trim()||q.trim().length>120||/[\u0000-\u001f\u007f]/u.test(q))return invalid('Enter a search term of 1 to 120 printable characters.');
    const result=await dispatchPage(pool,context(req),filters,q.trim().toLowerCase());
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
