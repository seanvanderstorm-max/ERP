import {createHash,randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {bad,conflict,corrupt,headPin,id,positive,sha,type V} from './amendment-base.js';
import {renderCustomerAmendment} from './amendment-document.js';
import {claimId} from './carrier-estimate.js';
import {amendmentAccess,amendmentAt,requestKey} from './customer-amendments.js';

const table='roof_ops.customer_amendment_edition',rendererFor=(a:V)=>a.acceptedCounter?'roofus-customer-amendment-html-v2':'roofus-customer-amendment-html-v1';
const hashBytes=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const fileName=(amendment:string,rev:number)=>'roofus-amendment-'+amendment+'-edition-'+rev+'.html';
const notFound=():never=>{throw new ApiError('NOT_FOUND',404,'The customer amendment or requested edition was not found.');};
function parse(p:V){
  exact(p,['expectedRevision','expectedSha256','approvalRevision','approvalSha256']);
  if(!positive(p.approvalRevision)||!sha(p.approvalSha256))return bad('Select the current approved amendment revision.');
  return {...headPin(p),approvalRevision:p.approvalRevision,approvalSha256:p.approvalSha256};
}
async function checked(c:PoolClient,row:V):Promise<V>{
  const e=row.event;
  if(!e||proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    e.amendmentId!==row.amendment_id||e.claimId!==row.claim_id||e.jobId!==row.job_id||e.branchId!==row.branch_id||e.approvalRevision!==row.approval_revision||
    e.approvalSha256!==row.approval_sha256||e.contentSha256!==row.content_sha256||e.byteLength!==row.byte_length||row.bytes.length!==e.byteLength||
    hashBytes(row.bytes)!==e.contentSha256||e.mediaType!=='text/html'||e.filename!==fileName(e.amendmentId,e.revision)||
    e.issueDate!==String(e.createdAt).slice(0,10))return corrupt();
  const approval=await amendmentAt(c,e.claimId,e.amendmentId,e.approvalRevision);
  if(!approval||approval.status!=='approved_for_presentation'||approval.sha256!==e.approvalSha256||approval.jobId!==e.jobId||approval.branchId!==e.branchId||
    approval.review.reviewedRevision!==e.pricedRevision||approval.review.reviewedSha256!==e.pricedSha256||e.renderer!==rendererFor(approval)||!renderCustomerAmendment(approval,e).equals(row.bytes))return corrupt();
  const cmd={expectedRevision:e.revision-1,expectedSha256:e.previousSha256,approvalRevision:e.approvalRevision,approvalSha256:e.approvalSha256};
  if(proposalHash({claimId:e.claimId,amendmentId:e.amendmentId,...cmd})!==row.request_sha256)return corrupt();
  return {...e,sha256:row.event_sha256};
}
export async function customerEditionAt(c:PoolClient,claim:string,amendment:string,revision?:number){
  const row=(await c.query('SELECT * FROM '+table+' WHERE claim_id=$1 AND amendment_id=$2 AND ($3::int IS NULL OR revision=$3) ORDER BY revision DESC LIMIT 1',[claim,amendment,revision??null])).rows[0];
  return row?checked(c,row):null;
}
export async function customerEditionManifest(c:PoolClient,claims:string[]){
  const out=[],heads=new Map<string,V>(),rows=(await c.query('SELECT * FROM '+table+' WHERE claim_id=ANY($1::uuid[]) ORDER BY amendment_id,revision',[claims])).rows;
  for(const row of rows){
    const e=await checked(c,row),prev=heads.get(e.amendmentId);
    if(e.revision!==(prev?.revision??0)+1||e.previousSha256!==(prev?.sha256??null))return corrupt();
    out.push({event:e,requestKey:row.request_key,requestSha256:row.request_sha256});heads.set(e.amendmentId,e);
  }
  return out;
}
export function registerCustomerEditions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/claims/:id/customer-amendments/:amendmentId/customer-editions',opts={preHandler:guard};
  app.get(path,opts,async(request,reply)=>{
    const claim=claimId(request),amendment=id((request.params as V).amendmentId),q=request.query as V,ctx=context(request);
    exact(q,['beforeRevision'],[]);
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||!positive(Number(q.beforeRevision))))return bad('Use a valid edition cursor.');
    const result=await withScope(pool,ctx,async c=>{
      await amendmentAccess(c,ctx,claim,false);const current=await amendmentAt(c,claim,amendment);if(!current)return notFound();
      const rows=(await c.query('SELECT * FROM '+table+' WHERE claim_id=$1 AND amendment_id=$2 AND ($3::int IS NULL OR revision<$3) ORDER BY revision DESC LIMIT 26',
        [claim,amendment,q.beforeRevision??null])).rows;
      const items=[];for(const row of rows.slice(0,25))items.push(await checked(c,row));
      const latest=q.beforeRevision===undefined?items[0]:await customerEditionAt(c,claim,amendment);
      return {approval:current.status==='approved_for_presentation'?{id:current.id,revision:current.revision,sha256:current.sha256}:null,
        revision:latest?.revision??0,sha256:latest?.sha256??null,items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(path+'/:editionRevision/file',opts,async(request,reply)=>{
    const claim=claimId(request),params=request.params as V,amendment=id(params.amendmentId),ctx=context(request);
    exact(request.query as V,[]);if(!/^[1-9]\d{0,9}$/.test(params.editionRevision)||!positive(Number(params.editionRevision)))return bad('Use a valid edition number.');
    const file=await withScope(pool,ctx,async c=>{
      await amendmentAccess(c,ctx,claim,false);
      const row=(await c.query('SELECT * FROM '+table+' WHERE claim_id=$1 AND amendment_id=$2 AND revision=$3',[claim,amendment,params.editionRevision])).rows[0];
      if(!row)return notFound();const e=await checked(c,row);return {filename:e.filename,bytes:row.bytes as Buffer};
    },true);
    return reply.header('Cache-Control','private, no-store').header('Content-Disposition','attachment; filename="'+file.filename+'"')
      .header('Content-Security-Policy',"default-src 'none'; sandbox").header('X-Content-Type-Options','nosniff').type('application/octet-stream').send(file.bytes);
  });
  app.post(path,opts,async(request,reply)=>{
    const claim=claimId(request),amendment=id((request.params as V).amendmentId),ctx=context(request),key=requestKey(request);
    exact(request.query as V,[]);const cmd=parse(request.body as V),requestSha=proposalHash({claimId:claim,amendmentId:amendment,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await amendmentAccess(c,ctx,claim,true);requireGrant(now,'contracts:create',job.branchId);
      const prior=(await c.query('SELECT * FROM '+table+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(prior){
        if(prior.claim_id!==claim||prior.amendment_id!==amendment||prior.request_sha256!==requestSha)return conflict('This key belongs to another customer edition.');
        return {event:await checked(c,prior),replayed:true};
      }
      if(job.state==='archived')return conflict('Archived jobs cannot create new customer editions.');
      const a=await amendmentAt(c,claim,amendment);if(!a)return notFound();
      if(a.status!=='approved_for_presentation'||a.revision!==cmd.approvalRevision||a.sha256!==cmd.approvalSha256)return conflict('Select the exact current approval for presentation.');
      const latest=await customerEditionAt(c,claim,amendment);
      if(cmd.expectedRevision!==(latest?.revision??0)||cmd.expectedSha256!==(latest?.sha256??null)||latest?.approvalRevision===a.revision)
        return conflict('The customer edition already exists or has changed. Refresh the list.');
      const company=(await c.query('SELECT name FROM roof_ops.legal_entity WHERE tenant_id=$1 AND id=$2',[now.tenantId,now.entityId])).rows[0];if(!company)return corrupt();
      const createdAt=new Date().toISOString(),revision=cmd.expectedRevision+1,document={revision,companyName:company.name,jobName:job.name,jobNumber:job.number,issueDate:createdAt.slice(0,10)};
      const bytes=renderCustomerAmendment(a,document),contentSha256=hashBytes(bytes);
      const event={...document,id:randomUUID(),actor:now.subject,createdAt,amendmentId:amendment,claimId:claim,jobId:job.id,branchId:job.branchId,previousSha256:cmd.expectedSha256,
        approvalRevision:a.revision,approvalSha256:a.sha256,pricedRevision:a.review.reviewedRevision,pricedSha256:a.review.reviewedSha256,renderer:rendererFor(a),
        contentSha256,byteLength:bytes.length,mediaType:'text/html',filename:fileName(amendment,revision)};
      const hash=proposalHash(event);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,claim_id,job_id,branch_id,amendment_id,id,revision,previous_revision,previous_sha256,actor,approval_revision,
        approval_sha256,bytes,byte_length,content_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [now.tenantId,now.entityId,claim,job.id,job.branchId,amendment,event.id,revision,latest?.revision??null,event.previousSha256,now.subject,
          a.revision,a.sha256,bytes,bytes.length,contentSha256,event,hash,key,requestSha]);
      return {event:{...event,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
