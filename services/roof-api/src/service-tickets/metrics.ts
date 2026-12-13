import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {dispatchBranches,dispatchFilters,dispatchFilterPredicate,dispatchProjection} from './dispatch.js';

// Each definition drives both its SQL count and the corresponding queue link.
const groups={
  total:{status:'all'},open:{status:'open'},closed:{status:'closed'},
  urgent:{status:'open',priority:'urgent'},overdue:{status:'open',due:'overdue'},
  dueToday:{status:'open',due:'today'},onHold:{status:'open',hold:'held'},undated:{status:'open',due:'undated'}
} as const;

const entries=Object.entries(groups);
const columns=entries.map(([key],index)=>
  `count(*) FILTER (WHERE ${dispatchFilterPredicate(5+index*4,4)}) AS "${key}"`);
const query=`SELECT ${columns.join(', ')} FROM (${dispatchProjection}) AS eligible`;

export function registerServiceMetrics(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/service-dispatch/metrics',{preHandler:guard},async(req,reply)=>{
    const ctx=context(req),q=req.query as Record<string,unknown>;
    const result=await withScope(pool,ctx,async c=>{
      const branches=await dispatchBranches(c,ctx);
      if(Object.keys(q).some(key=>key!=='asOf'))throw new ApiError('INVALID_REQUEST',400,'The metrics report accepts only a comparison date.');
      const {asOf}=dispatchFilters(q);
      const drills=entries.map(([key,overrides])=>{
        const filters={priority:'all',hold:'all',due:'all',asOf,...overrides};
        return {key,filters};
      });
      const parameters=drills.flatMap(({filters:f})=>[f.status,f.priority,f.hold,f.due]);
      const row=(await c.query(query,[ctx.tenantId,ctx.entityId,branches,asOf,...parameters])).rows[0];
      const counts=Object.fromEntries(drills.map(({key})=>{
        const count=Number(row[key]);
        if(!Number.isSafeInteger(count)||count<0)throw new ApiError('SERVICE_METRICS_INTEGRITY',503,'Service ticket count is outside the supported range.');
        return [key,count];
      }));
      return {asOf,counts,drilldowns:Object.fromEntries(drills.map(({key,filters})=>[key,filters]))};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
