import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {financeMember} from '../finance/service.js';
import {withScope} from '../db/scope.js';
import {historicalEvent} from './forecast-baseline.js';
import {reconstructForecastPacket} from './reconciliation.js';
import {history} from './service.js';
import {bad,corrupt,edition,exact,id,type V} from './model.js';

export function registerCashRoutes(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/cash-forecasts/:id/reconciliation/:revision',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;exact(q,['sha256']);
    if(!/^[1-9]\d*$/.test(p.revision)||!Number.isSafeInteger(Number(p.revision)))return bad('Choose a reviewed reconciliation edition.');
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await financeMember(c,context(req),'finance:read',false),planId=id(p.id);
      const env=await history({c,ctx,plan:null,history:[]},planId);
      const review=historicalEvent(env,{id:planId,revision:Number(p.revision),sha256:q.sha256},['review_forecast_reconciliation']);
      const prepared=historicalEvent(env,review.data.packet,['prepare_forecast_reconciliation']);
      const packet=await reconstructForecastPacket(env,prepared);
      if(review.actor===prepared.actor||packet.packetSha256!==review.result.packetSha256)return corrupt();
      return {verified:true,...packet,review:{...edition(review),actor:review.actor,decision:review.data.decision,reason:review.data.reason,reviewedAt:review.createdAt}};
    },true);
    return reply.send(result);
  });
}
