import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {groupEvidenceRead} from './group-download.js';
import {sealedEvidence} from './group-seal.js';
import {corrupt,edition} from './model.js';
export function registerGroupRoutes(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/group-reporting/:id/reconciliation/:revision',{preHandler:guard},async(req,reply)=>{
    const report=await groupEvidenceRead(pool,context(req),'finance:read',req,'seal_group_close',async(env,seal)=>{
      const evidence=await sealedEvidence(env,seal.data.approval);
      if(evidence.evidenceSha256!==seal.result.evidenceSha256||evidence.packet.packetSha256!==seal.result.packetSha256)return corrupt();
      return {verified:true,...evidence,seal:{...edition(seal),actor:seal.actor,at:seal.createdAt,reason:seal.data.reason}};
    });
    return reply.header('Cache-Control','private, no-store').send(report);
  });
}
