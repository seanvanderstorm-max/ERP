import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {id,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {stockBranch} from '../count-journal.js';
import {instant} from './p8bp.js';
import {duePage} from './p8bx.js';
export function registerEquipmentMaintenance(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/equipment/maintenance',{preHandler:guard},async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['at','afterId','limit'],['at']);
    const at=instant(q.at,false),after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,context(req),async c=>{const ctx=await stockBranch(c,context(req),branchId);return duePage({c,ctx,branchId},at,after,limit);},true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
