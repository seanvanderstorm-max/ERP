import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {bad,id,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {stockBranch} from '../count-journal.js';
import {history,notFound,pin} from './journal.js';
import {register} from './p8bp.js';
export function registerEquipmentMeters(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/equipment/:equipmentId/returns',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,branchId=id(p.branchId),equipmentId=id(p.equipmentId),q=req.query as V;exact(q,['beforeRevision','limit'],[]);
    const limit=pageLimit(q.limit),before=q.beforeRevision===undefined?Infinity:Number(q.beforeRevision);
    if(before!==Infinity&&(!Number.isSafeInteger(before)||before<=0||String(before)!==q.beforeRevision))return bad('Choose a positive return edition.');
    const result=await withScope(pool,context(req),async c=>{
      await stockBranch(c,context(req),branchId);
      const events=await history(c,branchId,equipmentId);if(events[0]?.event.operation!==register)return notFound();
      const candidates=events.map(x=>x.event).filter(e=>e.action==='inspect_equipment_return'&&e.result.checkout&&e.revision<before).reverse();
      const items=candidates.slice(0,limit).map(e=>({...pin(e),start:e.result.departedAt,end:e.result.returnedAt,report:e.result.inspectionReport}));
      return {items,nextBeforeRevision:candidates.length>limit?items.at(-1)!.revision:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
