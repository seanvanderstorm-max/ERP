import {registerComparisonRoutes as registerP9DM} from './routes-p9dm.js';
import {registerComparisonRoutes as registerP9DN} from './routes-p9dn.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requestKey} from '../claims/customer-amendments.js';
import {readComparison,writeComparison} from './service.js';
import {exact,type V} from './model.js';
export function registerComparativeStatements(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  registerP9DM(app,pool,guard,context);
  registerP9DN(app,pool,guard,context);
  const base='/v1/comparative-statements',opts={preHandler:guard};
  for(const [path,kind] of [[base,'list'],[base+'/forms','forms'],[base+'/:id','detail']] as const){
    app.get(path,opts,async(req,reply)=>{if(kind==='detail')exact(req.query as V,[]);
      return reply.header('Cache-Control','private, no-store').send(await readComparison(pool,context(req),kind,(kind==='detail'?req.params:req.query) as V));});
  }
  app.post(base,opts,async(req,reply)=>{exact(req.query as V,[]);const r=await writeComparison(pool,context(req),req.body as V,requestKey(req));
    return reply.code(r.replayed?200:201).header('Cache-Control','private, no-store').send(r);});
}
