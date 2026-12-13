import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {isoDate,submissionsByIds} from './package-submissions.js';
import {correspondenceByIds,openRequestPredicate} from './submission-correspondence.js';
import {lifecycleByIds} from './submission-lifecycle.js';
import {supplementMember} from './service.js';

type V=Record<string,any>;
type Position={date:string|null;id:string};
const invalid=(msg:string):never=>{throw new ApiError('INVALID_REQUEST',400,msg);};
const corrupt=():never=>{throw new ApiError('REQUEST_QUEUE_INTEGRITY',503,'An information request source could not be verified.');};
function filters(q:V){
  if(Object.keys(q).some(k=>!['submissionStatus','due','dueThrough','limit','cursor'].includes(k)))return invalid('Unknown request queue filter.');
  const status=q.submissionStatus??'active',due=q.due??(q.dueThrough===undefined?'all':'through');
  if(!['active','withdrawn','all'].includes(status)||!['all','through','undated'].includes(due)||
    (due==='through')!==(q.dueThrough!==undefined))return invalid('Select a valid submission status and due date filter.');
  if(q.limit!==undefined&&(typeof q.limit!=='string'||!/^[1-9]\d{0,2}$/.test(q.limit)||Number(q.limit)>100))return invalid('Page size must be from 1 to 100.');
  return {status,due,through:due==='through'?isoDate(q.dueThrough):null,limit:Number(q.limit??25)};
}
function encode(scope:string,p:Position){
  return Buffer.from(JSON.stringify([1,scope,p.date,p.id]),'utf8').toString('base64url');
}
function decode(token:unknown,scope:string):Position|null{
  if(token===undefined)return null;
  if(typeof token!=='string'||token.length>300||!/^[-_A-Za-z0-9]+$/.test(token))return invalid('Invalid request queue cursor.');
  try{
    const value=JSON.parse(Buffer.from(token,'base64url').toString('utf8'));
    if(!Array.isArray(value)||value.length!==4||value[0]!==1||value[1]!==scope||typeof value[3]!=='string'||!uuidPattern.test(value[3]))throw Error();
    const p={date:value[2]===null?null:isoDate(value[2]),id:value[3].toLowerCase()};
    if(encode(scope,p)!==token)throw Error();
    return p;
  }catch{return invalid('This cursor does not match the current scope or filters.');}
}

async function queue(c:PoolClient,ctx:RequestContext,q:V){
  const now=await supplementMember(c,ctx,'supplements:read',false),f=filters(q);
  const allowed=(await c.query('SELECT id FROM roof_ops.branch WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL ORDER BY id',[now.branchIds])).rows.map(r=>r.id);
  const scope=proposalHash({subject:now.subject,tenant:now.tenantId,entity:now.entityId,branches:allowed,status:f.status,due:f.due,through:f.through});
  const cursor=decode(q.cursor,scope);
  // Select authorized unanswered requests before either lookahead or limit. Resolve
  // human-readable labels and the thread's current revision only for that page.
  const {rows}=await c.query(`WITH page AS MATERIALIZED (
    SELECT e.id,e.due_date,e.submission_id,e.supplement_id,e.claim_id,e.job_id,e.branch_id,lifecycle.id AS lifecycle_id
    FROM roof_ops.supplement_submission_correspondence e
    LEFT JOIN LATERAL (SELECT id,status FROM roof_ops.supplement_submission_lifecycle l
      WHERE (l.tenant_id,l.entity_id,l.submission_id)=(e.tenant_id,e.entity_id,e.submission_id) ORDER BY l.revision DESC LIMIT 1) lifecycle ON true
    WHERE e.branch_id=ANY($1::uuid[]) AND ${openRequestPredicate}
      AND ($2::text='all' OR coalesce(lifecycle.status,'active')=$2)
      AND ($3::text='all' OR ($3='through' AND e.due_date<=$4::date) OR ($3='undated' AND e.due_date IS NULL))
      AND ($6::uuid IS NULL OR ($5::date IS NULL AND e.due_date IS NULL AND e.id>$6)
        OR ($5::date IS NOT NULL AND (e.due_date IS NULL OR (e.due_date,e.id)>($5::date,$6::uuid))))
    ORDER BY e.due_date ASC NULLS LAST,e.id LIMIT $7
  ) SELECT p.*,j.number AS job_number,j.name AS job_name,j.state AS job_state,j.customer_id,j.property_id,
      cr.data AS current_claim,sr.data AS current_supplement,cv.snapshot AS claim_snapshot,cv.snapshot_sha256 AS claim_sha,
      sv.snapshot AS supplement_snapshot,sv.snapshot_sha256 AS supplement_sha,h.id AS head_id
    FROM page p
    LEFT JOIN roof_ops.job j ON j.id=p.job_id AND j.branch_id=p.branch_id
    LEFT JOIN roof_ops.insurance_claim cr ON cr.id=p.claim_id AND cr.job_id=p.job_id AND cr.branch_id=p.branch_id
    LEFT JOIN roof_ops.insurance_supplement sr ON sr.id=p.supplement_id AND sr.claim_id=p.claim_id AND sr.job_id=p.job_id AND sr.branch_id=p.branch_id
    LEFT JOIN roof_ops.insurance_claim_version cv ON cv.record_id=cr.id AND cv.number=cr.revision
    LEFT JOIN roof_ops.insurance_supplement_version sv ON sv.record_id=sr.id AND sv.number=sr.revision
    LEFT JOIN LATERAL (SELECT id FROM roof_ops.supplement_submission_correspondence x WHERE x.submission_id=p.submission_id ORDER BY x.revision DESC LIMIT 1) h ON true
    ORDER BY p.due_date ASC NULLS LAST,p.id`,[allowed,f.status,f.due,f.through,cursor?.date??null,cursor?.id??null,f.limit+1]);
  const page=rows.slice(0,f.limit);
  if(!page.length)return {items:[],nextCursor:null};
  const correspondence=await correspondenceByIds(c,[...new Set<string>(page.flatMap(r=>[r.id,r.head_id]))]);
  const submissions=await submissionsByIds(c,[...new Set<string>(page.map(r=>r.submission_id))]);
  const statusIds=[...new Set<string>(page.map(r=>r.lifecycle_id).filter(Boolean))];
  const lifecycles=statusIds.length?await lifecycleByIds(c,statusIds):new Map<string,V>();
  const items=page.map(r=>{
    const event=correspondence.get(r.id),head=correspondence.get(r.head_id),submission=submissions.get(r.submission_id);
    const lifecycle=lifecycles.get(r.lifecycle_id),status=lifecycle?.status??'active',claim=r.claim_snapshot,supplement=r.supplement_snapshot;
    if(!event||!head||!submission||event.kind!=='information_request'||event.id!==r.id||head.submissionId!==submission.id||head.revision<event.revision||
      event.submissionId!==submission.id||event.submissionSha256!==submission.sha256||event.supplementId!==r.supplement_id||
      event.claimId!==r.claim_id||event.jobId!==r.job_id||event.branchId!==r.branch_id||!r.job_number||
      r.lifecycle_id&&(!lifecycle||lifecycle.submissionId!==submission.id||lifecycle.submissionSha256!==submission.sha256)||
      !claim||!supplement||proposalHash(claim)!==r.claim_sha||proposalHash(supplement)!==r.supplement_sha||
      proposalHash(claim.data)!==proposalHash(r.current_claim)||proposalHash(supplement.data)!==proposalHash(r.current_supplement)||
      claim.id!==r.claim_id||claim.jobId!==r.job_id||claim.branchId!==r.branch_id||claim.source.branchId!==r.branch_id||
      claim.source.customerId!==r.customer_id||claim.source.propertyId!==r.property_id||
      supplement.id!==r.supplement_id||supplement.claimId!==claim.id||supplement.jobId!==r.job_id||supplement.branchId!==r.branch_id)return corrupt();
    return {id:event.id,revision:event.revision,sha256:event.sha256,observedDate:event.observedDate,dueDate:event.dueDate,sourceReference:event.sourceReference,note:event.note,
      job:{id:r.job_id,number:r.job_number,name:r.job_name,state:r.job_state,branchId:r.branch_id},
      claim:{id:claim.id,claimReference:claim.data.claimReference,carrier:claim.data.carrier},
      supplement:{id:supplement.id,title:supplement.data.title,reference:supplement.data.reference},
      submission:{id:submission.id,sha256:submission.sha256,submissionReference:submission.submissionReference,submittedDate:submission.submittedDate,timeZone:submission.timeZone,
        status,editionId:submission.editionId,editionRevision:submission.editionRevision},
      correspondenceRevision:head.revision,correspondenceSha256:head.sha256};
  });
  const last=items.at(-1)!;
  return {items,nextCursor:rows.length>f.limit?encode(scope,{date:last.dueDate,id:last.id}):null};
}
export function registerInformationRequestQueue(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/supplements/open-information-requests',{preHandler:guard},async(request,reply)=>{
    const ctx=context(request),result=await withScope(pool,ctx,c=>queue(c,ctx,request.query as V),true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
