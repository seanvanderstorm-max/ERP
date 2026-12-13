import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay,isoDate} from '../supplements/package-submissions.js';
import type {SectionEvent} from './forms.js';
import {allowedRoofReportBranches} from './obligations.js';
import {choice,invalidReport,pageLimit,readReportCursor,reportCursor} from './paging.js';
import {verifiedSectionHistory,type Row} from './register.js';

export type ProgramWork={id:string;source:SectionEvent;kind:string;dueOn:string|null;owner:string|null;summary:string};
type Definition={program:'warranty'|'agreements';rootKind:'coverage_record'|'agreement_draft';kinds:Record<string,string>;
  project:(history:SectionEvent[],asOf:string)=>ProgramWork[]};
type WorkRow={id:string;kind:string;dueOn:string|null;dueStatus:string;owner:string|null;summary:string;
  sectionId:string;sectionName:string;sectionNumber:number;propertyId:string;branchId:string;sourceJobId:string;sourceEventId:string;sourceSha256:string};
type VerifiedWork=Pick<WorkRow,'id'|'kind'|'dueOn'|'owner'|'summary'|'sourceJobId'|'sourceEventId'|'sourceSha256'>;
type Saved={stamp:string;expires:number;bytes:number;payload:Buffer};
// Per route and app. Store the serialized projection only, including empty projections.
// Keep verified entries until expiry under capacity pressure so portfolios above the cap can still reuse a subset.
function projectionCache(){
  const entries=new Map<string,Saved>(),ttl=120_000,maxEntries=4096,maxBytes=8*1024*1024;
  let bytes=0;
  const remove=(key:string,value:Saved)=>{bytes-=value.bytes;entries.delete(key);};
  const sweep=setInterval(()=>{const now=performance.now();for(const [key,e] of entries)if(e.expires<=now)remove(key,e);},15_000).unref();
  return {
    read(key:string,stamp:string):VerifiedWork[]|undefined{
      const e=entries.get(key);if(!e)return;
      if(e.stamp!==stamp||e.expires<=performance.now()){remove(key,e);return;}
      return JSON.parse(e.payload.toString('utf8')) as VerifiedWork[];
    },
    save(key:string,stamp:string,rows:VerifiedWork[]){
      if(entries.size>=maxEntries||entries.has(key)||rows.length>2048)return;
      const json=JSON.stringify(rows),size=Buffer.byteLength(json)+2*(key.length+stamp.length)+256;
      if(size>512*1024||size+bytes>maxBytes)return;
      entries.set(key,{stamp,bytes:size,payload:Buffer.from(json),expires:performance.now()+ttl});bytes+=size;
    },
    close(){clearInterval(sweep);entries.clear();bytes=0;}
  };
}
const invalid=():never=>{throw new ApiError('ROOF_SECTION_INTEGRITY',503,'Roof program work could not be verified.');};
const orderOf=(row:{dueOn:string|null;kind:string})=>(row.dueOn??'~')+'|'+row.kind;
const byKey=(a:string,b:string)=>a<b?-1:a>b?1:0;
function dueStatus(day:string|null,asOf:string){
  if(!day)return 'undated';
  if(day===asOf)return 'today';
  return day<asOf?'overdue':'upcoming';
}
function verifiedWork(section:Row,rows:Row[],asOf:string,definition:Definition):VerifiedWork[]{
  const history=verifiedSectionHistory(section.id,rows),first=history[0],head=history.at(-1);
  if(!first||first.kind!=='register'||first.jobId!==section.origin_job_id||first.values.name!==section.name||
    !head||head.sha256!==section.head_sha256||head.revision!==section.head_revision)return invalid();
  const byId=new Map(history.map(e=>[e.id,e])),seen=new Set<string>();
  return definition.project(history,asOf).map(item=>{
    const identity=item.kind+'|'+item.id;
    if(seen.has(identity)||!Object.hasOwn(definition.kinds,item.kind)||!byId.has(item.id)||byId.get(item.source.id)?.sha256!==item.source.sha256||
      !item.summary?.trim()||item.dueOn!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(item.dueOn))return invalid();
    seen.add(identity);
    return {id:item.id,kind:item.kind,dueOn:item.dueOn,owner:item.owner,summary:item.summary,
      sourceJobId:item.source.jobId,sourceEventId:item.source.id,sourceSha256:item.source.sha256};
  });
}
async function enrich(c:PoolClient,ctx:RequestContext,branches:string[],items:WorkRow[]){
  if(!items.length)return [];
  const {rows}=await c.query(`SELECT j.id,j.number,j.branch_id,j.property_id,coalesce(alt.id,j.id) AS view_job_id
    FROM roof_ops.job j
    LEFT JOIN LATERAL (SELECT a.id FROM roof_ops.job a WHERE j.state='archived' AND
      (a.tenant_id,a.entity_id,a.branch_id,a.customer_id,a.property_id)=(j.tenant_id,j.entity_id,j.branch_id,j.customer_id,j.property_id)
      AND a.state<>'archived' ORDER BY a.id LIMIT 1) alt ON true
    WHERE j.tenant_id=$1 AND j.entity_id=$2 AND j.branch_id=ANY($3::uuid[]) AND j.id=ANY($4::uuid[])`,
    [ctx.tenantId,ctx.entityId,branches,[...new Set(items.map(r=>r.sourceJobId))]]);
  const jobs=new Map(rows.map(r=>[r.id,r]));
  return items.map(row=>{
    const job=jobs.get(row.sourceJobId);
    if(!job||job.branch_id!==row.branchId||job.property_id!==row.propertyId)return invalid();
    return {...row,sourceJobNumber:job.number,viewJobId:job.view_job_id};
  });
}

export function registerProgramQueue(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,
  context:(r:FastifyRequest)=>RequestContext,definition:Definition){
  const {program,rootKind,kinds}=definition,cache=projectionCache();
  app.addHook('onClose',async()=>cache.close());
  app.get('/v1/roof-programs/'+program+'/work',{preHandler:guard},async(req,reply)=>{
    const q=req.query as Record<string,unknown>,ctx=context(req);
    if(Object.keys(q).some(k=>!['asOf','kind','due','limit','cursor'].includes(k)))return invalidReport('Unknown work queue filter.');
    const asOf=q.asOf===undefined?calendarDay(new Date().toISOString(),'America/Chicago'):isoDate(q.asOf);
    const kind=choice(q.kind,['all',...Object.keys(kinds)]),due=choice(q.due,['all','overdue','today','upcoming','undated']),limit=pageLimit(q.limit);
    const result=await withScope(pool,ctx,async c=>{
      const branches=await allowedRoofReportBranches(c,ctx);
      const scope=proposalHash({program,member:ctx.subject,tenant:ctx.tenantId,entity:ctx.entityId,branches,asOf,kind,due,limit});
      const cursor=readReportCursor(q.cursor,scope,/^(?:\d{4}-\d{2}-\d{2}|~)\|[a-z][a-z0-9_]*$/);
      const items:WorkRow[]=[];
      let afterSection:string|null=null;
      // The earliest due item may be on any authorized section. Keep only a page of
      // winners across bounded section batches, ordering undated work after dated work.
      for(;;){
        const sections:Row[]=(await c.query(`WITH batch AS MATERIALIZED (
          SELECT s.id,s.name,s.number,s.property_id,s.branch_id,s.origin_job_id,s.xmin::text||s.ctid::text AS section_version
          FROM roof_ops.roof_section s WHERE s.tenant_id=$1 AND s.entity_id=$2 AND s.branch_id=ANY($3::uuid[])
          AND ($4::uuid IS NULL OR s.id>$4) AND EXISTS (SELECT 1 FROM roof_ops.roof_section_event e
            WHERE (e.tenant_id,e.entity_id,e.section_id,e.kind)=(s.tenant_id,s.entity_id,s.id,$5::text))
          AND NOT EXISTS (SELECT 1 FROM roof_ops.roof_section_event r
            WHERE (r.tenant_id,r.entity_id,r.section_id,r.kind)=(s.tenant_id,s.entity_id,s.id,'retire'))
          ORDER BY s.id LIMIT 128)
          SELECT b.*,h.revision AS head_revision,h.sha256 AS head_sha256,w.versions
          FROM batch b CROSS JOIN LATERAL (SELECT revision,sha256 FROM roof_ops.roof_section_event e
            WHERE e.tenant_id=$1 AND e.entity_id=$2 AND e.section_id=b.id ORDER BY revision DESC LIMIT 1) h
          CROSS JOIN LATERAL (SELECT encode(sha256(convert_to(string_agg(e.revision::text||':'||e.xmin::text||':'||e.ctid::text,',' ORDER BY e.revision),'UTF8')),'hex') AS versions
            FROM roof_ops.roof_section_event e WHERE e.tenant_id=$1 AND e.entity_id=$2 AND e.section_id=b.id) w
          ORDER BY b.id`,[ctx.tenantId,ctx.entityId,branches,afterSection,rootKind])).rows;
        if(!sections.length)break;
        // Tuple versions change on every SQL update, even an older version whose stored hash was left untouched.
        const batch=sections.map(section=>{
          const key=JSON.stringify([program,rootKind,ctx.subject,ctx.tenantId,ctx.entityId,section.branch_id,section.id,asOf]);
          const stamp=[section.section_version,section.head_revision,section.head_sha256,section.versions].join('|');
          return {section,key,stamp,cached:cache.read(key,stamp)};
        });
        const missing=batch.filter(row=>!row.cached).map(row=>row.section.id);
        const records=missing.length?await c.query(`SELECT * FROM roof_ops.roof_section_event WHERE tenant_id=$1 AND entity_id=$2 AND
          section_id=ANY($3::uuid[]) AND branch_id=ANY($4::uuid[]) ORDER BY section_id,revision`,
          [ctx.tenantId,ctx.entityId,missing,branches]):{rows:[]};
        const groups=new Map<string,Row[]>();
        for(const row of records.rows){
          const list=groups.get(row.section_id);if(list)list.push(row);else groups.set(row.section_id,[row]);
        }
        for(const {section,key,stamp,cached} of batch){
          const work=cached??verifiedWork(section,groups.get(section.id)??[],asOf,definition);
          if(!cached)cache.save(key,stamp,work);
          for(const item of work){
            const order=orderOf(item),status=dueStatus(item.dueOn,asOf);
            if(kind!=='all'&&item.kind!==kind||due!=='all'&&status!==due||cursor&&(order<cursor.order||order===cursor.order&&item.id<=cursor.id))continue;
            items.push({...item,dueStatus:status,sectionId:section.id,sectionName:section.name,sectionNumber:section.number,
              propertyId:section.property_id,branchId:section.branch_id});
          }
        }
        items.sort((a,b)=>byKey(orderOf(a),orderOf(b))||byKey(a.id,b.id));
        if(items.length>limit+1)items.length=limit+1;
        if(sections.length<128)break;
        afterSection=sections[sections.length-1]!.id;
      }
      const page=items.slice(0,limit),last=page.at(-1);
      return {program,asOf,kinds,items:await enrich(c,ctx,branches,page),
        nextCursor:items.length>limit&&last?reportCursor(scope,orderOf(last),last.id):null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
