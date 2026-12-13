import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {caseAccess} from '../delivery-resolution/service.js';
import {fieldAccess} from '../field/service.js';
import {collectionJobAccess} from '../claim-collections/collection-job-journal.js';
import {disputeHistory} from '../claim-collections/collection-payer-disputes.js';
import {proposalHash} from '../proposals/presentation.js';
import {startBranch,permitted} from './service.js';
import {latestStart} from './journal.js';
import type {V} from '../claims/amendment-base.js';
export const areas=['sales','field','supplier','collections'] as const;
export type Area=typeof areas[number];
export async function currentExceptions(c:PoolClient,ctx:RequestContext,branchId:string){
 const {now,branch}=await startBranch(c,ctx,branchId),clock=await latestStart(c,branch.id,'branch_clock'),zone=clock?.facts.zone??'America/Chicago';
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),mon=new Date(day+'T00:00:00Z');mon.setUTCDate(mon.getUTCDate()-(mon.getUTCDay()+6)%7);
 const visible:Area[]=[],items:V[]=[];async function add(area:Area,sql:string,args:any[]){visible.push(area);for(const r of (await c.query(sql,args)).rows)items.push({area,...r});}
 if(now.grants.includes('leads:read'))await add('sales',`SELECT id,revision,title AS label,owner_id::text AS owner,'Assigned sales owner' AS role,due_date::text AS day,
 CASE WHEN next_action='' THEN 'Choose next action' WHEN due_date IS NULL THEN 'Schedule next action' ELSE next_action END AS action
 FROM roof_ops.lead WHERE branch_id=$1 AND stage_code NOT IN ('won','lost') AND (due_date IS NULL OR due_date<=$2::date) ORDER BY id`,[branch.id,day]);
 if(permitted(now,fieldAccess))await add('field',`SELECT id,revision,'Daily field report' AS label,CASE WHEN state='draft' THEN prepared_by END AS owner,
 CASE WHEN state='draft' THEN 'Preparer' ELSE 'Independent reviewer needed' END AS role,data->>'fieldDate' AS day,state AS action
 FROM roof_ops.field_record WHERE branch_id=$1 AND state IN ('draft','in_review') ORDER BY id`,[branch.id]);
 if(permitted(now,caseAccess))await add('supplier',`SELECT id,revision,discrepancy_key AS label,CASE WHEN state='draft' THEN prepared_by END AS owner,
 CASE WHEN state='draft' THEN 'Preparer' ELSE 'Owner not assigned' END AS role,NULL::text AS day,state AS action
 FROM roof_ops.delivery_case WHERE branch_id=$1 AND state NOT IN ('voided','resolved') ORDER BY id`,[branch.id]);
 if(now.grants.includes('billing:read')&&now.grants.includes('claim-collections:read')){requireGrant(now,'claim-collections:read',branch.id);visible.push('collections');
 for(const r of (await c.query('SELECT record_id,job_id FROM roof_ops.collection_dispute_event WHERE branch_id=$1 AND revision=1 ORDER BY record_id',[branch.id])).rows){const {job}=await collectionJobAccess(c,now,r.job_id),{dispute:d}=await disputeHistory(c,job,r.record_id);
 if(d.status==='open'){const follow=d.followups?.current;items.push({area:'collections',id:d.disputeId,revision:d.revision,label:d.reason,owner:follow?.ownerName??null,role:'Collections owner',day:follow?.dueDate??null,action:follow?.nextAction??'Assign follow-up'});}}}
 const week=mon.toISOString().slice(0,10),base={branchId,week,asOf:day,zone,timezoneConfirmed:!!clock,areas:visible,items};return {...base,sha256:proposalHash(base)};
}
export const weeklyExceptions=(pool:Pool,ctx:RequestContext,branch:string)=>withScope(pool,ctx,c=>currentExceptions(c,ctx,branch),true);
