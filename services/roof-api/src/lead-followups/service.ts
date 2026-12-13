import type {Pool} from 'pg';
import {assertContext,requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';

const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const sorted=(values:string[])=>[...new Set(values)].sort();

/** A bounded live summary of accessible open leads; never joins customer or property data. */
export async function leadFollowups(pool:Pool,ctx:RequestContext,input:{through?:unknown;limit?:unknown}={}){
 assertContext(ctx);requireGrant(ctx,'leads:read');
 if(typeof input.through!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(input.through)||!Number.isFinite(Date.parse(input.through+'T00:00:00Z'))||new Date(input.through+'T00:00:00Z').toISOString().slice(0,10)!==input.through)return fail('INVALID_REQUEST',400,'A valid local date is required');
 if(input.limit!==undefined&&(typeof input.limit!=='string'||!/^(?:[1-9]|1\d|20)$/.test(input.limit)))return fail('INVALID_REQUEST',400,'Limit must be 1 to 20');
 const asOf=input.through,limit=input.limit===undefined?10:Number(input.limit);
 if(!uuidPattern.test(ctx.subject))return fail('FORBIDDEN',403,'Current membership required');
 return withScope(pool,ctx,async c=>{
  const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
  if(!member||!Array.isArray(member.grants)||!member.grants.includes('leads:read')||!Array.isArray(member.branch_ids))return fail('FORBIDDEN',403,'Current membership required');
  const allowed=new Set(member.grants as string[]),assigned=new Set((member.branch_ids as string[]).map(x=>x.toLowerCase()));
  const grants=sorted(ctx.grants.filter(x=>allowed.has(x))),branchIds=sorted(ctx.branchIds.map(x=>x.toLowerCase()).filter(x=>assigned.has(x)));
  if(!branchIds.length)return fail('FORBIDDEN',403,'Current branch access required');
  for(const branchId of branchIds)if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branchId])).rowCount)return fail('FOLLOWUPS_CHANGED',409,'Branch access changed. Refresh and try again.');
  // The counts and bounded list are derived from the same SQL statement/snapshot.
  const rows=(await c.query(`SELECT id,title,to_char(due_date,'YYYY-MM-DD') AS due_date,next_action,
    count(*) FILTER (WHERE due_date < $4::date) OVER() AS overdue_count,
    count(*) FILTER (WHERE due_date = $4::date) OVER() AS today_count
    FROM roof_ops.lead WHERE tenant_id=$1 AND entity_id=$2 AND branch_id=ANY($3::uuid[])
    AND stage_code NOT IN ('won','lost') AND due_date IS NOT NULL AND due_date <= $4::date
    ORDER BY due_date,id LIMIT $5`,[ctx.tenantId,ctx.entityId,branchIds,asOf,limit])).rows;
  const count=(value:unknown)=>{const n=Number(value??0);if(!Number.isSafeInteger(n)||n<0)throw new ApiError('FOLLOWUPS_INVALID',503,'Follow-up summary could not be verified');return n;};
  const overdue=count(rows[0]?.overdue_count),dueToday=count(rows[0]?.today_count);
  if(!Number.isSafeInteger(overdue+dueToday))return fail('FOLLOWUPS_INVALID',503,'Follow-up summary could not be verified');
  return {asOf,counts:{overdue,dueToday},records:rows.map(r=>({id:r.id,title:r.title,dueDate:r.due_date,nextAction:r.next_action})),hasMore:overdue+dueToday>rows.length,
   scope:{subject:ctx.subject.toLowerCase(),tenantId:ctx.tenantId.toLowerCase(),entityId:ctx.entityId.toLowerCase(),branchIds,grants}};
 });
}
