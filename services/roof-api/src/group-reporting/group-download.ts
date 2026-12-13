import type {FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {loadGroup} from './service.js';
import {bad,exact,historical,id,type Env,type V} from './model.js';

export function groupEvidenceRead<T>(pool:Pool,ctx:RequestContext,grant:string,req:FastifyRequest,action:string,read:(env:Env,event:V)=>Promise<T>){
  const p=req.params as V,q=req.query as V;
  exact(q,['sha256']);
  if(!/^[1-9]\d*$/.test(p.revision)||!Number.isSafeInteger(Number(p.revision)))return bad('Choose a saved group report edition.');
  return withScope(pool,ctx,async c=>{
    const member=await financeMember(c,ctx,grant,false);
    const env=await loadGroup(c,member,id(p.id),Number(p.revision));
    const event=historical(env,{id:env.workbookId,revision:Number(p.revision),sha256:q.sha256},action);
    return read(env,event);
  },true);
}
