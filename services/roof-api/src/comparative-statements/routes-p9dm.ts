import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {bad,corrupt,exact,id,requireEvent,type V} from './model.js';
import {comparativeCSV} from './statement-export.js';
import {loadComparison} from './service.js';
export function registerComparisonRoutes(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/comparative-statements/:id/exports/:revision.csv',{preHandler:guard},async(req,reply)=>{
    const params=req.params as V,query=req.query as V;
    exact(query,['sha256']);
    if(!/^[1-9]\d*$/.test(params.revision)||!Number.isSafeInteger(Number(params.revision)))
      return bad('Choose a valid comparative statement export revision.');
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await financeMember(c,context(req),'finance:export',false),workbook=id(params.id),revision=Number(params.revision);
      const env=await loadComparison(c,ctx,workbook,revision);
      const command=requireEvent(env,{id:workbook,revision,sha256:query.sha256},'export_comparative_csv');
      const file=comparativeCSV(env,command.data.approval);
      if(file.csvSha256!==command.result.csvSha256||file.packetSha256!==command.result.packetSha256)return corrupt();
      return file;
    },true);
    return reply.type('text/csv; charset=utf-8').header('Cache-Control','private, no-store')
      .header('Content-Disposition','attachment; filename="'+result.filename+'"').send(Buffer.from(result.bytes,'utf8'));
  });
}
