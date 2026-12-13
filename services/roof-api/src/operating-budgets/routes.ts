import {registerBudgetRoutes as registerP9CG} from './routes-p9cg.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requestKey} from '../claims/customer-amendments.js';
import {readBudget,writeBudget} from './service.js';
import {exact,type V} from './model.js';
export function registerOperatingBudgets(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  registerP9CG(app,pool,guard,context);
  const base='/v1/operating-budgets',opts={preHandler:guard};
  for(const [path,kind] of [[base,'list'],[base+'/forms','forms'],[base+'/:id','detail']] as const){
    app.get(path,opts,async(req,reply)=>{if(kind==='detail')exact(req.query as V,[]);
      return reply.header('Cache-Control','private, no-store').send(await readBudget(pool,context(req),kind,(kind==='detail'?req.params:req.query) as V));});
  }
  app.post(base,opts,async(req,reply)=>{exact(req.query as V,[]);const r=await writeBudget(pool,context(req),req.body as V,requestKey(req));
    return reply.code(r.replayed?200:201).header('Cache-Control','private, no-store').send(r);});
}
