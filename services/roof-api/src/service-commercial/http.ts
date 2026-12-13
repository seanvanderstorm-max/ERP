import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {jobFor} from '../service-tickets/http.js';
import {commercialForms,prerequisites,publicCommercialForm} from './forms.js';
import {commercialAccess,commercialContext,commercialForm,recordCommercial,type CommercialCommand} from './records.js';

type Params={jobId:string;ticketId:string;kind?:string};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
function parameters(req:FastifyRequest){
  const p=req.params as Params;
  if(!uuidPattern.test(p.jobId)||!uuidPattern.test(p.ticketId))return invalid('Select a valid job and ticket.');
  return {...p,jobId:p.jobId.toLowerCase(),ticketId:p.ticketId.toLowerCase()};
}
function fields(input:unknown,names:string[]){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!names.includes(k)))
    return invalid('Unexpected or missing service commercial fields.');
  return input as Record<string,unknown>;
}
function integer(raw:unknown,max:number){
  if(typeof raw!=='string'||!/^[1-9]\d{0,9}$/.test(raw)||Number(raw)>max)return invalid('Invalid commercial history page.');
  return Number(raw);
}
const sha=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function command(input:unknown):CommercialCommand{
  const body=fields(input,['expectedRevision','expectedSha256','expectedTicketRevision','expectedTicketSha256','values']);
  if(typeof body.expectedRevision!=='number'||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||
    typeof body.expectedTicketRevision!=='number'||!Number.isSafeInteger(body.expectedTicketRevision)||body.expectedTicketRevision<1||
    !sha(body.expectedTicketSha256)||(body.expectedRevision===0?body.expectedSha256!==null:!sha(body.expectedSha256))||!Object.hasOwn(body,'values'))
    return invalid('Supply both current histories and their checksums.');
  return body as CommercialCommand;
}

export function registerServiceCommercial(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const base='/v1/jobs/:jobId/service-tickets/:ticketId/commercial',opts={preHandler:guard};
  for(const endpoint of ['','/history','/forms/:kind']){
    app.get(base+endpoint,opts,async(req,reply)=>{
      const p=parameters(req),ctx=context(req),q=fields(req.query,endpoint==='/history'?['beforeRevision','limit']:[]);
      const result=await withScope(pool,ctx,async c=>{
        const grants=await commercialAccess(c,ctx),job=await jobFor(c,ctx,p.jobId,false);
        const {events,combined,metadata}=await commercialContext(c,job.id,p.ticketId);
        if(endpoint==='/forms/:kind')return {form:publicCommercialForm(commercialForm(p.kind!))};
        if(endpoint==='/history'){
          const limit=q.limit===undefined?25:integer(q.limit,100),before=q.beforeRevision===undefined?Infinity:integer(q.beforeRevision,2147483647);
          const last=Math.min(before-1,events.length),start=Math.max(0,last-limit),items=events.slice(start,last).reverse();
          return {items,nextBeforeRevision:start>0?items.at(-1)!.revision:null};
        }
        return {jobId:job.id,ticketId:p.ticketId,branchId:job.branch_id,...metadata,
          forms:commercialForms.filter(f=>job.state!=='archived'&&grants.includes(f.grant)&&(f.kind!=='bill_line_void'||grants.includes('cost:review'))&&prerequisites(f,combined)).map(publicCommercialForm),
          allForms:commercialForms.map(publicCommercialForm)};
      },true);
      return reply.header('Cache-Control','private, no-store').send(result);
    });
  }
  app.post(base+'/observations/:kind',opts,async(req,reply)=>{
    fields(req.query,[]);const p=parameters(req),ctx=context(req),cmd=command(req.body),key=req.headers['idempotency-key'];
    if(typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('Supply a stable request key.');
    const result=await withScope(pool,ctx,async c=>{
      // Acquire the same membership/branch/job locks as field commands before
      // evaluating the two immutable streams or serving an idempotent replay.
      const form=commercialForm(p.kind!),job=await jobFor(c,ctx,p.jobId,true,false,form.grant);
      const grants=await commercialAccess(c,ctx);
      if(form.kind==='bill_line_void'&&!grants.includes('cost:review'))
        throw new ApiError('FORBIDDEN',403,'Review access to both cost and billing is required for service reversals.');
      return recordCommercial(c,ctx,job,p.ticketId,form,cmd,key);
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
