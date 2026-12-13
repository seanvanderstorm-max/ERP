import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {bad,id,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {stockBranch} from '../count-journal.js';
import {assetPage} from './p8bp.js';

export function registerEquipment(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/branches/:branchId/equipment';
  app.get(path,{preHandler:guard},async(req,reply)=>{
    const {branchId:input}=req.params as V,branchId=id(input),q=req.query as V;
    exact(q,['search','afterId','limit'],[]);
    const search=q.search??'';
    if(typeof search!=='string'||search.length>160)return bad('Enter up to 160 characters for equipment search.');
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await stockBranch(c,context(req),branchId);
      return assetPage({c,ctx,branchId},search.trim(),q.afterId===undefined?null:id(q.afterId),pageLimit(q.limit));
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
