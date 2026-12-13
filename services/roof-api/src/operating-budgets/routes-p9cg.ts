import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {bad,corrupt,exact,id,requireEvent,type V} from './model.js';
import {outlookCSV} from './outlook-csv.js';
import {loadBudget} from './service.js';
export function registerBudgetRoutes(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/operating-budgets/:id/exports/:revision.csv',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;exact(q,['sha256']);
    if(!/^[1-9]\d*$/.test(p.revision)||!Number.isSafeInteger(Number(p.revision)))return bad('Choose a valid outlook export edition.');
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await financeMember(c,context(req),'finance:export',false);
      const book=id(p.id),revision=Number(p.revision);
      const env=await loadBudget(c,ctx,book,revision);
      const event=requireEvent(env,{id:book,revision,sha256:q.sha256},'export_outlook');
      const csv=outlookCSV(env,event.data.approval);
      if(csv.csvSha256!==event.result.csvSha256||csv.packetSha256!==event.result.packetSha256)return corrupt();
      return csv;
    },true);
    return reply.type('text/csv; charset=utf-8').header('Cache-Control','private, no-store')
      .header('Content-Disposition','attachment; filename="'+result.filename+'"').send(result.bytes);
  });
}
