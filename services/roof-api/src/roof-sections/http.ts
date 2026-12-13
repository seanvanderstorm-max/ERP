import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {jobFor} from '../service-tickets/http.js';
import {allowanceBalance} from './allowance-balance.js';
import {sectionReview} from './section-review.js';
import {ticketChoices} from './ticket-link.js';
import {canRecord,publicSectionForm,sectionForm,sectionForms} from './forms.js';
import {getSection,listSections,recordSection,sectionEvent,sectionHistory,type Row} from './register.js';

type Params={jobId:string;sectionId?:string;kind?:string};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
function uuid(value:unknown){
  if(typeof value!=='string'||!uuidPattern.test(value))return invalid('Select a valid job and roof section.');
  return value.toLowerCase();
}
function fields(input:unknown,allowed:string[],required=false):Row{
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k))||
    (required&&allowed.some(k=>!Object.hasOwn(input,k))))return invalid('Invalid roof section fields.');
  return input as Row;
}
function page(query:unknown,cursor:string){
  const q=fields(query,[cursor,'limit']);
  function pos(v:unknown,max:number){
    if(typeof v!=='string'||!(/^[1-9]\d{0,9}$/).test(v)||Number(v)>max)return invalid('Invalid roof section page.');
    return Number(v);
  }
  return {limit:q.limit===undefined?25:pos(q.limit,100),before:q[cursor]===undefined?null:pos(q[cursor],2147483647)};
}
export function registerRoofSections(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const base='/v1/jobs/:jobId/roof-sections',opts={preHandler:guard};
  function read<T>(req:FastifyRequest,fn:(c:PoolClient,job:Row,p:Params)=>Promise<T>){
    const p=req.params as Params,ctx=context(req);
    return withScope(pool,ctx,async c=>fn(c,await jobFor(c,ctx,uuid(p.jobId),false,true),p),true);
  }
  app.get(base,opts,async(req,reply)=>{
    const {before,limit}=page(req.query,'beforeNumber');
    const result=await read(req,async(c,job)=>({...await listSections(c,job,before,limit),forms:sectionForms.map(publicSectionForm)}));
    return reply.send(result);
  });
  app.get(base+'/forms/:kind',opts,async(req,reply)=>{
    fields(req.query,[]);
    return reply.send(await read(req,async(_c,_job,p)=>({form:publicSectionForm(sectionForm(p.kind!))})));
  });
  app.get(base+'/:sectionId',opts,async(req,reply)=>{
    fields(req.query,[]);
    const data=await read(req,async(c,job,p)=>{
      const section=await getSection(c,job,uuid(p.sectionId)),events=await sectionHistory(c,section.id);
      return {section,forms:sectionForms.filter(f=>canRecord(f,events)).map(publicSectionForm),allForms:sectionForms.map(publicSectionForm)};
    });
    return reply.send(data);
  });
  app.get(base+'/:sectionId/service-review',opts,async(req,reply)=>{
    const q=fields(req.query,['kind','day','after','revision']),kind=String(q.kind??''),day=String(q.day??'');
    const data=await read(req,async(c,job,p)=>{const section=await getSection(c,job,uuid(p.sectionId)),events=await sectionHistory(c,section.id);
      return sectionReview(section,events,kind,day,q.after,q.revision);});
    return reply.header('Cache-Control','private, no-store').send(data);
  });
  app.get(base+'/:sectionId/allowance-balance/:sourceId',opts,async(req,reply)=>{
    fields(req.query,[]);
    const sourceId=uuid((req.params as {sourceId:string}).sourceId);
    const data=await read(req,async(c,job,p)=>{
      const section=await getSection(c,job,uuid(p.sectionId)),history=await sectionHistory(c,section.id);
      return {jobId:job.id,sectionId:section.id,revision:section.revision,latestSha256:section.latestSha256,...allowanceBalance(history,sourceId)};
    });
    return reply.header('Cache-Control','private, no-store').send(data);
  });
  app.get(base+'/:sectionId/ticket-choices',opts,async(req,reply)=>{
    const q=fields(req.query,['limit','afterId']),{limit}=page(q.limit===undefined?{}:{limit:q.limit},'beforeRevision');
    const after=q.afterId===undefined?null:uuid(q.afterId);
    return reply.send(await read(req,async(c,job,p)=>{
      const section=await getSection(c,job,uuid(p.sectionId));
      return ticketChoices(c,job,section.id,after,limit);
    }));
  });
  app.get(base+'/:sectionId/history',opts,async(req,reply)=>{
    const {before,limit}=page(req.query,'beforeRevision');
    return reply.send(await read(req,async(c,job,p)=>{
      const section=await getSection(c,job,uuid(p.sectionId));
      const {rows}=await c.query('SELECT * FROM roof_ops.roof_section_event WHERE section_id=$1 AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT $3',
        [section.id,before,limit+1]);
      const items=rows.slice(0,limit).map(sectionEvent);
      return {items,nextBeforeRevision:rows.length>limit?items.at(-1)!.revision:null};
    }));
  });
  for(const creating of [true,false]){
    app.post(creating?base:base+'/:sectionId/observations/:kind',opts,async(req,reply)=>{
      fields(req.query,[]);
      const ctx=context(req),p=req.params as Params,key=req.headers['idempotency-key'];
      const command=fields(req.body,creating?['jobRevision','values']:['expectedRevision','expectedSha256','values'],true);
      const revision=creating?command.jobRevision:command.expectedRevision;
      if(typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key)||!Number.isSafeInteger(revision)||revision<1||revision>2147483647||
        (!creating&&(typeof command.expectedSha256!=='string'||!/^[a-f0-9]{64}$/.test(command.expectedSha256))))
        return invalid('Supply the current revision, checksum and Idempotency-Key.');
      const result=await withScope(pool,ctx,async c=>{
        const job=await jobFor(c,ctx,uuid(p.jobId),true,true),form=sectionForm(creating?'register':p.kind!);
        if(!creating&&form.kind==='register')return invalid('Register a new section from the property register.');
        return recordSection(c,ctx,job,creating?null:uuid(p.sectionId),form,command,key);
      });
      return reply.code(result.replayed?200:201).send(result);
    });
  }
}
