import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {id,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {effectiveProduction,productionAccess,productionRow} from '../../production/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {stockBranch} from '../count-journal.js';
import {instant} from './p8bp.js';
import {availability} from './p8bt.js';
export function registerEquipmentBookings(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/branches/:branchId/equipment',opts={preHandler:guard};
  app.get(path+'/:equipmentId/availability',opts,async(req,reply)=>{
    const p=req.params as V,branchId=id(p.branchId),equipmentId=id(p.equipmentId),q=req.query as V;
    exact(q,['at']);const at=instant(q.at,false);
    const result=await withScope(pool,context(req),async c=>{const ctx=await stockBranch(c,context(req),branchId);return availability({c,ctx,branchId},equipmentId,at);},true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(path+'/plans',opts,async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['afterId','limit'],[]);
    const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await stockBranch(c,context(req),branchId);productionAccess(ctx);
      const rows=await c.query("SELECT r.id FROM roof_ops.production_record r JOIN roof_ops.production_version v ON (r.tenant_id,r.entity_id,r.id,r.effective_revision)=(v.tenant_id,v.entity_id,v.record_id,v.number) WHERE r.branch_id=$1 AND r.kind='plan' AND v.snapshot->>'state'='approved' AND ($2::uuid IS NULL OR r.id>$2) ORDER BY r.id LIMIT $3",[branchId,after,limit+1]);
      const items=[];
      for(const row of rows.rows.slice(0,limit)){
        const r=await productionRow(c,ctx,row.id),plan=(await effectiveProduction(c,r))!;
        items.push({id:r.id,revision:r.effectiveRevision,sha256:proposalHash(plan),title:plan.data.title,crewId:plan.data.crewId,jobId:plan.jobId,intervals:plan.data.intervals});
      }
      return {items,nextAfterId:rows.rows.length>limit?items.at(-1)!.id:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
