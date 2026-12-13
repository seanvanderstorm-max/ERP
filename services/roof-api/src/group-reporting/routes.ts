import {registerGroupRoutes as registerP9AY} from './routes-p9ay.js';
import {registerGroupRoutes as registerP9AZ} from './routes-p9az.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requestKey} from '../claims/customer-amendments.js';
import {readGroup,writeGroup} from './service.js';
import {exact,type V} from './model.js';
export function registerGroupReporting(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 registerP9AY(app,pool,guard,context);
 registerP9AZ(app,pool,guard,context);
 const base='/v1/group-reporting',opts={preHandler:guard};
 for(const [path,kind] of [[base,'list'],[base+'/forms','forms'],[base+'/inbox','inbox'],[base+'/:id','detail']] as const){
   app.get(path,opts,async(req,reply)=>{if(kind==='detail')exact(req.query as V,[]);
     return reply.header('Cache-Control','private, no-store').send(await readGroup(pool,context(req),kind,(kind==='detail'?req.params:req.query) as V));});}
 app.post(base,opts,async(req,reply)=>{exact(req.query as V,[]);const replyData=await writeGroup(pool,context(req),req.body as V,requestKey(req));
   return reply.code(replyData.replayed?200:201).header('Cache-Control','private, no-store').send(replyData);});
}
