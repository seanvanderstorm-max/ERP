import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../../auth/context.js';
import {bad,id,positive,sha,type V} from '../../claims/amendment-base.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {stockBranch} from '../count-journal.js';
import {closeGrants,reproduceClose} from './p8cv.js';
export function registerCloseVerification(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/inventory-operations/reconciliations/:recordId/reproduce',{preHandler:guard},async(req,reply)=>{
    const params=req.params as V,branchId=id(params.branchId),recordId=id(params.recordId),q=req.query as V;exact(q,['revision','sha256']);
    if(typeof q.revision!=='string'||!/^\d{1,10}$/.test(q.revision)||!positive(Number(q.revision))||!sha(q.sha256))return bad('Choose a retained packet edition and checksum.');
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await stockBranch(c,context(req),branchId);
      for(const grant of closeGrants)requireGrant(ctx,grant,branchId);
      return reproduceClose({c,ctx,branchId},{recordId,revision:Number(q.revision),sha256:q.sha256});
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
