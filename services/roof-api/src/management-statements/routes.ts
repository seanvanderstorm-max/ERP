import {registerManagementRoutes as registerP9ET} from './routes-p9et.js';
import {registerManagementRoutes as registerP9EU} from './routes-p9eu.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requestKey} from '../claims/customer-amendments.js';
import {readManagement,writeManagement} from './service.js';
import {exact,type V} from './model.js';
export function registerManagementStatements(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  registerP9ET(app,pool,guard,context);
  registerP9EU(app,pool,guard,context);
  const base='/v1/management-statements',opts={preHandler:guard};
  for(const [path,kind] of [[base,'list'],[base+'/forms','forms'],[base+'/:id','detail']] as const){
    app.get(path,opts,async(req,reply)=>{if(kind==='detail')exact(req.query as V,[]);
      return reply.header('Cache-Control','private, no-store').send(await readManagement(pool,context(req),kind,(kind==='detail'?req.params:req.query) as V));});
  }
  app.post(base,opts,async(req,reply)=>{exact(req.query as V,[]);const r=await writeManagement(pool,context(req),req.body as V,requestKey(req));
    return reply.code(r.replayed?200:201).header('Cache-Control','private, no-store').send(r);});
}
