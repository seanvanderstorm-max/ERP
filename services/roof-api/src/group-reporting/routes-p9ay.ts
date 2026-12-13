import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {groupEvidenceRead} from './group-download.js';
import {groupCSV} from './group-csv.js';
import {corrupt} from './model.js';

export function registerGroupRoutes(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/group-reporting/:id/exports/:revision.csv',{preHandler:guard},async(req,reply)=>{
    const result=await groupEvidenceRead(pool,context(req),'finance:export',req,'request_group_export',async(env,event)=>{
      const checked=await groupCSV(env,event.data.approval);
      if(checked.csvSha256!==event.result.csvSha256||checked.packetSha256!==event.result.packetSha256)return corrupt();
      return checked;
    });
    return reply.type('text/csv; charset=utf-8').header('Cache-Control','private, no-store')
      .header('Content-Disposition','attachment; filename="'+result.filename+'"').send(result.bytes);
  });
}
