import {jobBacktest} from './job-backtest.js';
import {receiptReview} from './receipt-review.js';
import {registerCashRoutes as registerP9Z} from './routes-p9z.js';
import {registerCashRoutes as registerP9Y} from './routes-p9y.js';
import {registerCashRoutes as registerP9U} from './routes-p9u.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requestKey} from '../claims/customer-amendments.js';
import {command,read} from './service.js';
import {exact,type V} from './model.js';
export function registerCashForecasts(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  registerP9U(app,pool,guard,context);
  registerP9Y(app,pool,guard,context);
  registerP9Z(app,pool,guard,context);
  const base='/v1/cash-forecasts',opts={preHandler:guard};
  app.get(base+'/:id/job-backtests/:jobId',opts,async(req,reply)=>{const p=req.params as V;return reply.header('Cache-Control','private, no-store').send(await jobBacktest(pool,context(req),p.id,p.jobId,req.query as V));});
  app.get(base+'/:id/receipts/:lineId',opts,async(req,reply)=>{exact(req.query as V,[]);const p=req.params as V;return reply.header('Cache-Control','private, no-store').send(await receiptReview(pool,context(req),p.id,p.lineId));});
  for(const [path,kind] of [[base,'list'],[base+'/forms','forms'],[base+'/sources','sources'],[base+'/:id','detail']] as const){
    app.get(path,opts,async(req,reply)=>{if(kind==='detail')exact(req.query as V,[]);const q=kind==='detail'?req.params:req.query;
      return reply.header('Cache-Control','private, no-store').send(await read(pool,context(req),kind,q as V));});}
  app.post(base,opts,async(req,reply)=>{exact(req.query as V,[]);const result=await command(pool,context(req),req.body as V,requestKey(req));
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);});
}
