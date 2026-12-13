import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {cashCSV} from './cash-csv.js';
import {historicalEvent} from './forecast-baseline.js';
import {history} from './service.js';
import {bad,corrupt,exact,id,type V} from './model.js';

export function registerCashRoutes(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/cash-forecasts/:id/exports/:revision.csv',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;exact(q,['sha256']);
    if(!/^[1-9]\d*$/.test(p.revision)||!Number.isSafeInteger(Number(p.revision)))return bad('Select an exact export edition.');
    const record=await withScope(pool,context(req),async c=>{
      const ctx=await financeMember(c,context(req),'finance:export',false),planId=id(p.id);
      const env=await history({c,ctx,plan:null,history:[]},planId);
      const exported=historicalEvent(env,{id:planId,revision:Number(p.revision),sha256:q.sha256},['request_forecast_export']);
      const result=cashCSV(env,exported.data.snapshot);
      if(result.csvSha256!==exported.result.csvSha256||result.projectionSha256!==exported.result.projectionSha256)return corrupt();
      return result;
    },true);
    return reply.type('text/csv; charset=utf-8')
      .header('Content-Disposition','attachment; filename="'+record.filename+'"').send(record.contents);
  });
}
