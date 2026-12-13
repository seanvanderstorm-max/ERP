import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../../auth/context.js';
import {date,id,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {stockBranch} from '../count-journal.js';
import {rentalAccess} from './p8cb.js';
import {rentalPage} from './p8cc.js';
export function registerRentalExposure(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/equipment/rental-exposure',{preHandler:guard},async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['cutoff','afterId','limit'],['cutoff']);
    const cutoff=date(q.cutoff),after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const r=await withScope(pool,context(req),async c=>{const ctx=await stockBranch(c,context(req),branchId);
      for(const g of rentalAccess)requireGrant(ctx,g,branchId);return rentalPage({c,ctx,branchId},cutoff,after,limit);},true);
    return reply.header('Cache-Control','private, no-store').send(r);
  });
}
