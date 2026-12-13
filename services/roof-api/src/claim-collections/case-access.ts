import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {claimMember,claimRetained,scopedClaim} from '../claims/service.js';

export const collectionRead='claim-collections:read',collectionWrite='claim-collections:write';
export async function collectionCaseAccess(c:PoolClient,ctx:RequestContext,claim:string,mutate=false){
  const grant=mutate?collectionWrite:collectionRead,now=await claimMember(c,ctx,grant,mutate);
  requireGrant(now,collectionRead);
  if(mutate)await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
  const {r,job}=await scopedClaim(c,now,claim,grant,mutate);requireGrant(now,collectionRead,job.branchId);await claimRetained(c,r);return {now,job};
}
