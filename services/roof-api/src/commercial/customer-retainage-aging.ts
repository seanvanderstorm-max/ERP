import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {access,current} from './schedule.js';
import {eventFrom} from './progress-event.js';
import {ageMovements,agingDate,agingIntegrity,agingReport,type HoldMovement} from './retainage-aging.js';

export async function customerRetainageAging(c:PoolClient,ctx:RequestContext,contractId:string,asOf:string) {
  agingDate(asOf);
  const {basis}=await current(c,await access(c,ctx),contractId);
  const result=await c.query(`SELECT * FROM roof_ops.commercial_progress_event
    WHERE contract_id=$1 AND action='accept' AND event->>'throughDate'<=$2
    AND (event->>'createdAt')::timestamptz < (($2::date+1)::timestamp AT TIME ZONE 'UTC')
    ORDER BY revision`,[contractId,asOf]);
  const movements:HoldMovement[]=[];
  let previous=0n,lastSha:string|null=null,number=0;
  for(const row of result.rows) {
    const event=eventFrom(row,contractId);
    if(event.state!=='accepted'||event.preparedBy===event.actor||event.applicationNumber!==++number||event.priorAcceptedSha256!==lastSha)
      return agingIntegrity();
    const held=BigInt(event.retainage?.totalHeldCents??'0');
    if(held!==previous) movements.push({sourceId:event.id,sourceSha256:event.sha256,sourceReference:'Application '+event.applicationNumber,
      heldSince:event.throughDate,approvedAt:event.createdAt,changeCents:String(held-previous)});
    previous=held;lastSha=event.sha256;
  }
  const {jobId,branchId}=basis;
  const position={contractId,jobId,branchId,reference:contractId,...ageMovements(asOf,movements)};
  return {contractId,jobId,branchId,...agingReport('customer',asOf,[position])};
}

export function getCustomerRetainageAging(pool:Pool,ctx:RequestContext,contractId:string,asOf:string){
  return withScope(pool,ctx,c=>customerRetainageAging(c,ctx,contractId,asOf),'repeatable-read');
}
export function registerCustomerRetainageAging(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/contracts/:id/retainage-aging',{preHandler:guard},r=>{
    const id=(r.params as {id:string}).id,query=r.query as Record<string,unknown>;
    if (!uuidPattern.test(id)||Object.keys(query).some(k=>k!=='asOf')) throw new ApiError('INVALID_REQUEST',400,'Invalid customer aging request');
    return getCustomerRetainageAging(pool,context(r),id.toLowerCase(),agingDate(query.asOf));
  });
}
