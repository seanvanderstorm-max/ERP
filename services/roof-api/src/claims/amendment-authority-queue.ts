import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {bad,corrupt,id,type V} from './amendment-base.js';
import {decisionAt} from './amendment-decisions.js';
import {customerEditionAt} from './amendment-editions.js';
import {instrumentState} from './amendment-instruments.js';
import {presentationAt} from './amendment-presentations.js';
import {pinEvent} from './amendment-replacement.js';
import {amendmentTable,checkedAmendment} from './customer-amendments.js';
import {claimMember} from './service.js';

export const queueFormat='roofus-customer-authority-queue-v1';
export function queueFilter(q:V){
  const branchId=id(q.branchId),status=q.status??'open',search=q.search??'';
  if(!['open','closed','all'].includes(status)||typeof search!=='string'||search.trim().length>200||/\p{Cc}/u.test(search))
    return bad('Select a queue status and enter a search of up to 200 characters.');
  return {branchId,status:status as string,search:search.trim()};
}
type Filter=ReturnType<typeof queueFilter>;
export async function queueAccess(c:PoolClient,ctx:RequestContext,branch:string,download:boolean,lock=false){
  const now=await claimMember(c,ctx,'claims:read',lock);requireGrant(now,'claims:read',branch);requireGrant(now,'contracts:read',branch);requireGrant(now,'supplements:read',branch);
  if(download)requireGrant(now,'contracts:export',branch);
  const active=await c.query(lock?'SELECT id FROM roof_ops.lock_billing_branch($1)':'SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[branch]);
  if(!active.rowCount)throw new ApiError('NOT_FOUND',404,'Active branch not found.');
  return now;
}
// Latest decision and instrument are joined before applying the status or paging filter.
const source=`FROM (SELECT DISTINCT ON (amendment_id) * FROM ${amendmentTable} WHERE branch_id=$1 ORDER BY amendment_id,revision DESC) a
  JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id)=(a.tenant_id,a.entity_id,a.job_id,a.branch_id)
  JOIN roof_ops.customer cu ON (cu.tenant_id,cu.entity_id,cu.id)=(j.tenant_id,j.entity_id,j.customer_id)
  JOIN roof_ops.insurance_claim cl ON (cl.tenant_id,cl.entity_id,cl.id,cl.job_id,cl.branch_id)=(a.tenant_id,a.entity_id,a.claim_id,a.job_id,a.branch_id)
  LEFT JOIN LATERAL (SELECT decision_status FROM roof_ops.customer_amendment_decision WHERE amendment_id=a.amendment_id ORDER BY revision DESC LIMIT 1) d ON true
  LEFT JOIN LATERAL (SELECT status FROM roof_ops.customer_amendment_instrument WHERE amendment_id=a.amendment_id ORDER BY revision DESC LIMIT 1) i ON true
  WHERE ($2='all' OR $2=CASE WHEN d.decision_status='declined' OR d.decision_status='signed' AND i.status IS DISTINCT FROM 'recorded' THEN 'closed' ELSE 'open' END)
  AND ($3='' OR strpos(lower(concat_ws(' ',a.event->>'title',j.number,j.name,cu.display_name,cl.data->>'claimReference')),lower($3))>0)`;
function workStage(a:V,edition:V|null,p:V|null){
  if(!a.pricing)return 'price_draft';if(a.status==='returned')return 'correct_price';if(a.status!=='approved_for_presentation')return 'review_price';
  if(!edition||edition.approvalSha256!==a.sha256)return 'prepare_edition';if(!p)return 'record_presentation';
  return p.editionId!==edition.id?'replace_presentation':null;
}
function openAction(d:V|null,p:V|null,stage:string|null,instrument:V|null){
  if(instrument)return 'verify_signed_instrument';
  if(!p)return stage??'record_presentation';
  switch(d?.decisionStatus){
    case 'declined':case 'signed':return 'none';
    case 'awaiting_verification':return 'verify_signature';
    case 'counteroffer_pending':return 'review_counteroffer';
    case 'counter_accepted_awaiting_edition':return stage==='replace_presentation'?'replace_presentation':'prepare_counter_revision';
    default:return d?.action==='return_signature'?'correct_signature':'await_customer';
  }
}
export async function queueRows(c:PoolClient,q:Filter,after:string|null,limit:number){
  const {rows}=await c.query(`SELECT a.*,j.number AS job_number,j.name AS job_name,j.state AS job_state,j.customer_id AS actual_customer,
    cu.display_name AS customer_name,cl.data->>'claimReference' AS claim_ref ${source}
    AND ($4::uuid IS NULL OR a.amendment_id>$4) ORDER BY a.amendment_id LIMIT $5`,[q.branchId,q.status,q.search,after,limit]);
  const items:V[]=[];
  for(const raw of rows){
    const a=await checkedAmendment(c,raw);if(a.base.customerId!==raw.actual_customer||a.branchId!==q.branchId)return corrupt();
    const e=await customerEditionAt(c,a.claimId,a.amendmentId),p=await presentationAt(c,a.claimId,a.amendmentId),d=await decisionAt(c,a.claimId,a.amendmentId);
    const state=d?.decisionStatus==='signed'?await instrumentState(c,a):null,pending=state?.pending??null;
    const stage=workStage(a,e,p),nextAction=openAction(d,p,stage,pending),status=nextAction==='none'?'closed':'open';
    if(q.status!=='all'&&q.status!==status)return corrupt();
    items.push({amendmentId:a.amendmentId,title:a.title,claimId:a.claimId,claimReference:raw.claim_ref,branchId:a.branchId,jobId:a.jobId,jobState:raw.job_state,
      jobNumber:raw.job_number,jobName:raw.job_name,customerId:a.base.customerId,customerName:raw.customer_name,status,nextAction,
      preparationAction:status==='closed'||d?.decisionStatus==='awaiting_verification'||d?.decisionStatus==='signed'?null:stage,decisionStatus:d?.decisionStatus??'pending',
      amendment:pinEvent(a),supplementEdition:a.supplementEdition,customerEdition:e?{...pinEvent(e),contentSha256:e.contentSha256}:null,
      presentation:p,decision:d,effectiveAuthority:state?.effective??null,pendingInstrument:pending,proposedNetCents:a.pricing?.totals.netChangeCents??null});
  }
  return items;
}
export async function queueCount(c:PoolClient,q:Filter){
  const count=Number((await c.query('SELECT count(*) AS count '+source,[q.branchId,q.status,q.search])).rows[0].count);
  if(!Number.isSafeInteger(count))return corrupt();return count;
}
