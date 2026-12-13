import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {choice,invalidReport,pageLimit,reportId} from '../roof-sections/paging.js';
import {publicForm,serviceForms} from '../service-tickets/forms.js';
import {jobFor} from '../service-tickets/http.js';
import {publicCommercialForm,type CommercialSource} from './forms.js';
import {billingPosition,evidenceCategories} from './position.js';
import {commercialAccess,commercialContext,commercialForm,integrity} from './records.js';

export function reportQuery(input:unknown,allowed:string[]){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k)))return invalidReport('Unrecognized service billing report filter.');
  return input as Record<string,unknown>;
}
function validatePin(value:unknown,expected:string){
  if(value===undefined)return;
  if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))return invalidReport('Invalid billing evidence checksum.');
  if(value!==expected)throw new ApiError('REVISION_CONFLICT',409,'Billing evidence changed. Refresh the reconciliation to review the current source.');
}

function descriptor(e:CommercialSource){
  return e.ticketRevision?publicCommercialForm(commercialForm(e.kind)):publicForm(serviceForms.find(f=>f.kind===e.kind)??integrity());
}
function sourceDetail(e:CommercialSource,history:CommercialSource[]){
  const form=descriptor(e);
  const references:Record<string,{id:string;kind:string;title:string;stream:'field'|'commercial';revision:number;sha256:string}>={};
  for(const field of form.fields){
    const selected=e.values[field.key];
    if(field.type!=='event-reference'||selected===undefined||selected===null||selected==='')continue;
    const target=history.find(entry=>entry.id===selected),kinds=field.referenceKinds??(field.referenceKind?[field.referenceKind]:[]);
    if(!target||kinds.length&&!kinds.includes(target.kind))return integrity();
    if(target.ticketRevision?(!e.ticketRevision||target.revision>=e.revision):target.revision>(e.ticketRevision??e.revision-1))return integrity();
    references[field.key]={id:target.id,kind:target.kind,title:descriptor(target).title,stream:target.ticketRevision?'commercial':'field',revision:target.revision,sha256:target.sha256};
  }
  return {stream:e.ticketRevision?'commercial':'field',event:e,form,references};
}

export function registerServicePosition(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const base='/v1/jobs/:jobId/service-tickets/:ticketId/commercial/position';
  for(const endpoint of ['','/sources','/sources/:sourceId']){
    app.get(base+endpoint,{preHandler:guard},async(req,reply)=>{
      const p=req.params as Record<string,string>,jobId=reportId(p.jobId),ticketId=reportId(p.ticketId),ctx=context(req);
      const q=reportQuery(req.query,endpoint==='/sources'?['category','afterId','limit','expectedPositionSha256']:endpoint?['expectedSha256']:[]);
      const result=await withScope(pool,ctx,async c=>{
        await commercialAccess(c,ctx);
        const job=await jobFor(c,ctx,jobId,false),data=await commercialContext(c,jobId,ticketId);
        if(endpoint==='/sources/:sourceId'){
          const id=reportId(p.sourceId),e=data.combined.find(entry=>entry.id===id);
          if(!e)throw new ApiError('NOT_FOUND',404,'Source not found on this service ticket.');
          validatePin(q.expectedSha256,e.sha256);
          return sourceDetail(e,data.combined);
        }
        const {report,sources}=billingPosition(jobId,ticketId,data.combined,data.metadata);
        if(!endpoint){
          const t=(await c.query('SELECT number FROM roof_ops.service_ticket WHERE id=$1 AND job_id=$2',[ticketId,jobId])).rows[0];
          return {...report,number:t.number,branchId:job.branch_id};
        }
        validatePin(q.expectedPositionSha256,report.positionSha256);
        const category=choice(q.category,evidenceCategories),limit=pageLimit(q.limit),after=q.afterId===undefined?null:reportId(q.afterId);
        const filtered=sources.filter(s=>category==='all'||s.categories.includes(category));
        if(after&&!filtered.some(e=>e.id===after))return invalidReport('The cursor does not belong to this ticket and evidence category.');
        const remaining=filtered.filter(s=>!after||s.id>after),page=remaining.slice(0,limit);
        const items=category==='all'?page:page.map(s=>({...s,category}));
        return {items,nextAfterId:remaining.length>limit?page.at(-1)!.id:null,positionSha256:report.positionSha256};
      },true);
      return reply.header('Cache-Control','private, no-store').send(result);
    });
  }
}
