import type {PoolClient} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {bad,date as validDay,id,type V} from '../../claims/amendment-base.js';
import {collectionMember} from '../../claim-collections/collection-job-journal.js';
import {ApiError} from '../../domain/errors.js';
import {exact} from '../../estimates/calculation.js';
import {conflict} from '../count-journal.js';
import {canonical,date,field,history,notFound,reference,source,stockFields,table,type Definition,type Env} from './journal.js';

export const assign:Definition={
  phase:'P8D',action:'assign_blind_recount',title:'Assign a blind recount',
  fields:[...stockFields,field('assigneeId','Assigned counter','member'),field('dueDate','Recount due','date')],
  async execute(env,data){
    const e=await source(env,data),assigneeId=id(data.assigneeId),dueDate=validDay(data.dueDate);
    if(assigneeId===env.ctx.subject)return conflict('Assign the blind recount to another person.');
    if(dueDate<e.data.countDate)return bad('Choose a due date on or after the source count.');
    const member=await env.c.query('SELECT id FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3 AND $4=ANY(branch_ids)',
      [assigneeId,env.ctx.tenantId,env.ctx.entityId,env.branchId]);
    if(!member.rowCount)return notFound();
    const assigned=await env.c.query('SELECT 1 FROM '+table+' a WHERE branch_id=$1 AND assigned_to=$2 AND stock_id=$3 AND revision=1 AND operation=$4 '+
      "AND event#>>'{data,sourceSha256}'=$5 AND NOT EXISTS(SELECT 1 FROM "+table+' next WHERE next.record_id=a.record_id AND next.revision>1)',
      [env.branchId,assigneeId,e.stockId,'assign_blind_recount',e.sha256]);
    if(assigned.rowCount)return conflict('This member already has an open recount of the selected edition.');
    const {itemCode,itemName,unit,location,bin}=e.data;
    return {stockId:e.stockId,assigneeId,status:'assigned',data:{stockId:e.stockId,sourceRevision:e.revision,sourceSha256:e.sha256,assigneeId,dueDate},
      result:{stock:{itemCode,itemName,unit,location,bin},summary:'Blind recount assigned for '+itemCode+' at '+location+'.'}};
  }
};
export async function worker(c:PoolClient,ctx:RequestContext,branchId:string,write:boolean){
  const active=await collectionMember(c,ctx,[],write);
  if(!active.branchIds.includes(branchId))throw new ApiError('FORBIDDEN',403,'Permission denied');
  const query=write?'SELECT id FROM roof_ops.lock_billing_branch($1)':'SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL';
  if(!(await c.query(query,[branchId])).rowCount)return notFound();
  return active;
}
export async function mine(env:Env,recordId:string){
  if(!(await env.c.query('SELECT 1 FROM '+table+' WHERE branch_id=$1 AND record_id=$2 AND assigned_to=$3 AND revision=1 AND operation=$4',
    [env.branchId,recordId,env.ctx.subject,assign.action])).rowCount)return notFound();
  return history(env.c,env.branchId,recordId);
}
export function blindTask(first:V,latest:V){
  return {id:first.recordId,stock:first.result.stock,dueDate:first.data.dueDate,status:latest.status,
    observation:latest.status==='observed'?latest.data.observation:null};
}
export function observed(data:V){
  exact(data,['countDate','sourceReference','usable','damaged','quarantined','thirdParty']);
  return {countDate:date(data.countDate),sourceReference:reference(data.sourceReference),...canonical(data)};
}
