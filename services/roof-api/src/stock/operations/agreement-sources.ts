import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {requireGrant} from '../../auth/context.js';
import {id,positive,sha,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {mapRow} from '../../records/repository.js';
import {cashRetained} from '../../cash/packet.js';
import {cashMember} from '../../cash/service.js';
import {exact} from '../../estimates/calculation.js';
import {agreementVersions} from '../../roof-sections/agreement-scope.js';
import {sectionEvent,sectionHistory} from '../../roof-sections/register.js';
import {stockBranch,conflict} from '../count-journal.js';
import {notFound,type Env} from './journal.js';
export const agreementAccess=['jobs:read','properties:read','customers:read','billing:read','cash:read','ar-shadow:read','finance:read','finance:entity',
  'handoff:read','cost:read','completion:read','field:read','production:read','contracts:read','purchasing:read','material-receipts:read','delivery-resolution:read','documents:read'];
export async function roofSource(env:Env,ref:V,kinds:string[]){
  exact(ref,['sectionId','eventId','revision','sha256']);
  const sectionId=id(ref.sectionId),eventId=id(ref.eventId);
  const section=(await env.c.query('SELECT id,branch_id,customer_id,property_id,origin_job_id FROM roof_ops.roof_section WHERE id=$1 AND branch_id=$2',[sectionId,env.branchId])).rows[0];
  if(!section)return notFound();
  const history=await sectionHistory(env.c,sectionId),event=history.find(e=>e.id===eventId);
  if(!event||!kinds.includes(event.kind)||event.revision!==ref.revision||event.sha256!==ref.sha256)return conflict('Choose the retained roof section evidence and its exact edition.');
  return {section,history,event,pin:{sectionId,eventId,revision:event.revision,sha256:event.sha256}};
}
export async function customerFunding(env:Env,ref:V){
  exact(ref,['id','revision','sha256','invoiceId']);
  const recordId=id(ref.id),invoiceId=id(ref.invoiceId);
  if(!positive(ref.revision)||!sha(ref.sha256))return conflict('Choose an accepted receipt allocation edition.');
  await cashMember(env.c,env.ctx,'cash:read',false);
  const root=(await env.c.query("SELECT * FROM roof_ops.cash_record WHERE id=$1 AND kind='application' FOR SHARE",[recordId])).rows[0];
  if(!root)return notFound();
  const r=await cashRetained(env.c,mapRow(root)),v=r.effective;
  if(r.root.state!=='accepted'||!v||v.snapshot.revision!==ref.revision||v.sha256!==ref.sha256)return conflict('Select the current accepted customer allocation.');
  const s=v.snapshot,line=s.data.allocations.find((l:V)=>l.invoiceId===invoiceId),invoice=s.packet.invoices.find((l:V)=>l.id===invoiceId);
  if(s.data.fundingKind!=='receipt'||!s.packet.calculation.ready||!line||!invoice||invoice.currency!=='USD')return conflict('Choose a USD customer invoice allocation supported by a receipt.');
  const job=(await env.c.query('SELECT id,customer_id,property_id FROM roof_ops.job WHERE id=$1 AND branch_id=$2',[invoice.job.id,env.branchId])).rows[0];
  if(!job||job.customer_id!==s.data.customerId)return notFound();
  return {pin:{id:recordId,revision:s.revision,sha256:v.sha256,invoiceId},receipt:s.packet.funding,job,amount:BigInt(line.amountCents),date:s.data.applicationDate};
}
export function registerAgreementSources(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/inventory-operations/agreement-sources',{preHandler:guard},async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['kind','afterId','limit'],['kind']);
    const kinds=q.kind==='agreement'?agreementVersions:q.kind==='delivery'?['visit_done']:null;
    if(!kinds)return conflict('Choose agreement or delivery evidence.');
    const after=q.afterId?id(q.afterId):null,limit=pageLimit(q.limit);
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await stockBranch(c,context(req),branchId);await cashMember(c,ctx,'cash:read',false);
      for(const grant of agreementAccess)requireGrant(ctx,grant,branchId);
      const rows=await c.query("SELECT e.*,s.name FROM roof_ops.roof_section_event e JOIN roof_ops.roof_section s ON (s.tenant_id,s.entity_id,s.id)=(e.tenant_id,e.entity_id,e.section_id) WHERE s.branch_id=$1 AND e.kind=ANY($2::text[]) AND ($3::uuid IS NULL OR e.id>$3) ORDER BY e.id LIMIT $4",[branchId,kinds,after,limit+1]);
      const items=rows.rows.slice(0,limit).map(row=>{
        const e=sectionEvent(row);
        return {sectionId:e.sectionId,eventId:e.id,revision:e.revision,sha256:e.sha256,kind:e.kind,
          label:row.name+' · '+(e.values.source??e.values.work??e.values.reference??e.kind)+' · edition '+e.revision};
      });
      return {items,nextAfterId:rows.rows.length>limit?items.at(-1)!.eventId:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
