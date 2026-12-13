import {createHash,randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,sha,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {collectionMember,pageLimit} from '../claim-collections/collection-job-journal.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {closeHistory,closeVisible} from './cutoff-closes.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing} from './contract-facts.js';
import {handoffFormat,handoffPack,handoffTotals,handoffWorkpaper} from './controller-handoff-pack.js';
import {accountingCutoff} from './policy-assignments.js';
import {policyBranch} from './recognition-policies.js';
import {signedJobAccess} from './signed-job-base.js';

export const handoffTable='roof_ops.wip_controller_handoff_receipt';
const bytes=(pack:V)=>Buffer.from(stableJSON(pack)+'\n','utf8');
const byteHash=(content:Buffer)=>createHash('sha256').update(content).digest('hex');
const downloadPath=(branch:string,review:string)=>'/v1/branches/'+branch+'/wip-controller-handoff/reviews/'+review+'/download';
async function verifiedReceipt(c:PoolClient,now:RequestContext,branch:string,r:V){
  const receipt=r.receipt,content=r.packet as Buffer;
  if(!receipt||receipt.id!==r.id||receipt.branchId!==branch||r.branch_id!==branch||receipt.cutoff!==r.day||receipt.actor!==r.actor||receipt.packSha256!==r.pack_sha256||
    receipt.byteSha256!==r.byte_sha256||receipt.byteLength!==r.byte_length||receipt.byteLength!==content.length||receipt.financialEffect!=='none'||
    receipt.downloadPath!==downloadPath(branch,r.id)||proposalHash(receipt)!==r.receipt_sha256||byteHash(content)!==r.byte_sha256||
    proposalHash({branchId:branch,cutoff:r.day,packSha256:receipt.packSha256,reason:receipt.reason})!==r.request_sha256)return workpaperCorrupt();
  let pack:V;
  try{pack=JSON.parse(content.toString('utf8'));}catch{return workpaperCorrupt();}
  const {sha256,...body}=pack;
  if(pack.format!==handoffFormat||pack.scope.branchId!==branch||pack.scope.cutoff!==r.day||pack.scope.currency!=='USD'||pack.financialEffect!=='none'||
    sha256!==r.pack_sha256||proposalHash(body)!==sha256||!content.equals(bytes(pack))||!pack.workpapers.length||pack.coverage.includedFrozenCount!==pack.workpapers.length||
    proposalHash(handoffTotals(pack.workpapers))!==proposalHash(pack.totals))return workpaperCorrupt();
  let prior='',visible=true;
  for(const row of pack.workpapers){
    if(typeof row.job?.id!=='string'||row.job.id<=prior)return workpaperCorrupt();prior=row.job.id;
    const {job}=await signedJobAccess(c,now,row.job.id);if(job.branchId!==branch)return workpaperCorrupt();
    const frozen=(await closeHistory(c,job,r.day,row.close.revision)).at(-1);
    if(!frozen||frozen.event.action!=='review_close'||frozen.event.decision!=='accept'||frozen.event.sha256!==row.close.sha256)return workpaperCorrupt();
    if(!closeVisible(now,frozen))visible=false;
    // Job names and numbers are descriptive identifiers as observed at issue time.
    if(proposalHash(handoffWorkpaper(row.job,frozen))!==proposalHash(row))return workpaperCorrupt();
  }
  return {receipt,pack,content,visible};
}
export async function handoffPreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read','finance:export'].every(g=>now.grants.includes(g)))return [];
  const {rows}=await c.query('SELECT *,cutoff::text AS day FROM '+handoffTable+' WHERE branch_id=ANY($1::uuid[]) ORDER BY branch_id,cutoff,id',[now.branchIds]);
  const out:V[]=[];for(const r of rows){const v=await verifiedReceipt(c,now,r.branch_id,r);out.push(v.visible?{receipt:v.receipt,pack:v.pack,requestKey:r.request_key,requestSha256:r.request_sha256}:
    {id:r.id,branchId:r.branch_id,cutoff:r.day,restricted:true});}return out;
}
export function registerControllerHandoff(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const H='/v1/branches/:branchId/wip-controller-handoff',opts={preHandler:guard};
  app.get(H,opts,async(req,reply)=>{
    const ctx=context(req),branch=id((req.params as V).branchId),q=req.query as V;exact(q,['cutoff']);const cutoff=accountingCutoff(q.cutoff);
    const value=await withScope(pool,ctx,async c=>{
      const now=await policyBranch(c,ctx,branch);requireGrant(now,'contracts:read',branch);const pack=await handoffPack(c,now,branch,cutoff);
      return {pack,canExport:pack.workpapers.length>0&&now.grants.includes('finance:export'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(value);
  });
  app.get(H+'/reviews',opts,async(req,reply)=>{
    const ctx=context(req),branch=id((req.params as V).branchId),q=req.query as V;exact(q,['cutoff','afterId','limit'],['cutoff']);
    const cutoff=accountingCutoff(q.cutoff),after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const value=await withScope(pool,ctx,async c=>{
      const now=await policyBranch(c,ctx,branch);requireGrant(now,'contracts:read',branch);requireGrant(now,'finance:export',branch);
      const items:V[]=[];let cursor=after;
      while(items.length<=limit){
        const rs=(await c.query('SELECT *,cutoff::text AS day FROM '+handoffTable+' WHERE branch_id=$1 AND cutoff=$2 AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4',[branch,cutoff,cursor,limit+1])).rows;
        for(const r of rs){const checked=await verifiedReceipt(c,now,branch,r);if(checked.visible)items.push(checked.receipt);if(items.length>limit)break;}
        if(rs.length<=limit)break;cursor=rs.at(-1)!.id;
      }return {items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.id:null,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(value);
  });
  app.post(H+'/reviews',opts,async(req,reply)=>{
    exact(req.query as V,[]);const ctx=context(req),branch=id((req.params as V).branchId),p=req.body as V;exact(p,['cutoff','packSha256','reason']);
    const cutoff=accountingCutoff(p.cutoff),reason=sourceParagraph(p.reason,1000,'the controller handoff review'),key=requestKey(req);
    if(!sha(p.packSha256))return bad('Select the exact reviewed controller packet.');const hash=proposalHash({branchId:branch,cutoff,packSha256:p.packSha256,reason});
    const value=await withScope(pool,ctx,async c=>{
      const membership=await collectionMember(c,ctx,['jobs:read','contracts:read','finance:read','finance:export'],true);
      for(const grant of ['jobs:read','contracts:read','finance:read','finance:export'])requireGrant(membership,grant,branch);
      // Follow job writers' membership, entity and branch lock order while capturing the branch edition.
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',membership.tenantId,membership.entityId])]);
      const now=await policyBranch(c,membership,branch,'finance:export');
      const old=(await c.query('SELECT *,cutoff::text AS day FROM '+handoffTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(old){
        if(old.request_sha256!==hash||old.branch_id!==branch)return workpaperConflict('This key belongs to a different controller export review.');
        const checked=await verifiedReceipt(c,now,branch,old);if(!checked.visible)throw new ApiError('FORBIDDEN',403,'Current source permissions are required to retrieve the reviewed packet.');
        return {receipt:checked.receipt,replayed:true};
      }
      const pack=await handoffPack(c,now,branch,cutoff);
      if(!pack.workpapers.length||pack.sha256!==p.packSha256)return workpaperConflict('Refresh the accepted cutoff workpapers and review the exact available packet before issuing it.');
      const content=bytes(pack),rid=randomUUID(),receipt={id:rid,branchId:branch,cutoff,actor:now.subject,createdAt:new Date().toISOString(),reason,packSha256:pack.sha256,byteSha256:byteHash(content),byteLength:content.length,downloadPath:downloadPath(branch,rid),financialEffect:'none'};
      await c.query('INSERT INTO '+handoffTable+'(tenant_id,entity_id,branch_id,cutoff,id,actor,request_key,request_sha256,pack_sha256,byte_sha256,byte_length,packet,receipt,receipt_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
        [now.tenantId,now.entityId,branch,cutoff,rid,now.subject,key,hash,pack.sha256,receipt.byteSha256,content.length,content,receipt,proposalHash(receipt)]);return {receipt,replayed:false};
    });return reply.code(value.replayed?200:201).header('Cache-Control','private, no-store').send(value);
  });
  app.get(H+'/reviews/:reviewId/download',opts,async(req,reply)=>{
    exact(req.query as V,[]);const ctx=context(req),p=req.params as V,branch=id(p.branchId),rid=id(p.reviewId);
    const result=await withScope(pool,ctx,async c=>{
      const now=await policyBranch(c,ctx,branch);requireGrant(now,'contracts:read',branch);requireGrant(now,'finance:export',branch);
      const r=(await c.query('SELECT *,cutoff::text AS day FROM '+handoffTable+' WHERE branch_id=$1 AND id=$2',[branch,rid])).rows[0]??workpaperMissing();
      const checked=await verifiedReceipt(c,now,branch,r);if(!checked.visible)throw new ApiError('FORBIDDEN',403,'The retained packet contains source evidence outside your current access.');return checked;
    },true);
    return reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').header('X-Content-SHA256',result.receipt.byteSha256)
      .header('X-RoofUs-Pack-SHA256',result.receipt.packSha256).header('Content-Disposition','attachment; filename="roofus-wip-'+result.receipt.cutoff+'-'+rid+'.json"')
      .type('application/json; charset=utf-8').send(result.content);
  });
}
