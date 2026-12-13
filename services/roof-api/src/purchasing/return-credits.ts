import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {uuidPattern} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {caseAccess,caseRow,effectiveCase} from '../delivery-resolution/service.js';
import {payableMember} from '../payables/service.js';
import {payableRetained} from '../payables/packet.js';
import {quantity} from '../material-receipts/calculation.js';
import {exact} from '../estimates/calculation.js';

async function acceptedReturn(c:PoolClient,ctx:RequestContext,id:string,lock=false){
  caseAccess(ctx);const root=await caseRow(c,ctx,id,lock),review=await effectiveCase(c,root);
  if(!review||!['accepted','resolved'].includes(root.state)||review.data.remedy!=='return'||quantity(review.data.supplierReceivedQuantity)<=0n)
    throw new ApiError('RETURN_NOT_ACKNOWLEDGED',409,'Open an accepted return with a confirmed supplier receipt');
  const version=(await c.query('SELECT id FROM roof_ops.delivery_case_version WHERE record_id=$1 AND number=$2',[id,root.effectiveRevision])).rows[0];
  const purchase=review.sourceSnapshot.sourceSnapshot;
  return {versionId:version.id as string,issueId:review.sourceSnapshot.issueId as string,jobId:root.jobId as string,vendorId:purchase.purchaseSnapshot.vendorId as string};
}

export async function returnCredits(pool:Pool,ctx:RequestContext,id:string,cursor?:string){
  if(cursor!==undefined&&!uuidPattern.test(cursor))throw new ApiError('INVALID_REQUEST',400,'Invalid credit cursor');
  return withScope(pool,ctx,async c=>{
    const now=await payableMember(c,ctx,'payables:read',false),source=await acceptedReturn(c,now,id);
    const rows=(await c.query(`SELECT p.*,l.case_id AS linked_case_id FROM roof_ops.payable_record p LEFT JOIN roof_ops.return_credit_link l
      ON (l.tenant_id,l.entity_id,l.credit_id)=(p.tenant_id,p.entity_id,p.id)
      WHERE p.kind='credit' AND p.state='accepted' AND p.packet#>>'{source,effective,snapshot,data,issueId}'=$1
        AND p.packet#>>'{source,effective,snapshot,data,vendorId}'=$2 AND p.packet#>>'{source,effective,snapshot,jobId}'=$3
        AND ($4::uuid IS NULL OR p.id>$4) ORDER BY p.id LIMIT 26`,[source.issueId,source.vendorId,source.jobId,cursor??null])).rows;
    const records=[];
    for(const {linked_case_id,...raw} of rows.slice(0,25)){
      const credit=await payableRetained(c,mapRow(raw)),v=credit.effective;
      if(!v)throw new ApiError('PAYABLE_INTEGRITY',503,'Accepted credit evidence unavailable');
      records.push({id:credit.id,versionId:v.versionId,title:v.snapshot.data.title,reference:v.snapshot.packet.source.effective.snapshot.data.reference,used:!!linked_case_id});
    }
    const links=(await c.query('SELECT credit_id,credit_version_id,case_version_id,reference,recorded_at FROM roof_ops.return_credit_link WHERE case_id=$1 ORDER BY recorded_at,credit_id',[id])).rows.map(mapRow);
    return {caseVersionId:source.versionId,records,links,nextCursor:rows.length>25?records.at(-1)!.id:null};
  },true);
}

export async function matchReturnCredit(pool:Pool,ctx:RequestContext,id:string,input:Record<string,unknown>){
  exact(input,['caseVersionId','creditId','creditVersionId']);
  if(Object.values(input).some(v=>typeof v!=='string'||!uuidPattern.test(v)))throw new ApiError('INVALID_REQUEST',400,'Choose retained editions of the return and credit');
  try{return await withScope(pool,ctx,async c=>{
    const now=await payableMember(c,ctx,'payables:review'),source=await acceptedReturn(c,now,id,true);
    const raw=(await c.query("SELECT * FROM roof_ops.payable_record WHERE id=$1 AND kind='credit' FOR UPDATE",[input.creditId])).rows[0];
    if(!raw)throw new ApiError('NOT_FOUND',404,'Supplier credit unavailable');
    const credit=await payableRetained(c,mapRow(raw)),v=credit.effective;
    const prior=(await c.query('SELECT * FROM roof_ops.return_credit_link WHERE credit_id=$1',[input.creditId])).rows[0];
    if(prior){
      if(prior.case_id!==id||prior.case_version_id!==input.caseVersionId||prior.credit_version_id!==input.creditVersionId)throw new ApiError('CREDIT_ALREADY_MATCHED',409,'This supplier credit already has a recorded return match');
      return {matched:true,replayed:true};
    }
    const evidence=v?.snapshot.packet.source.effective.snapshot;
    if(raw.state!=='accepted'||!v||v.versionId!==input.creditVersionId||source.versionId!==input.caseVersionId||!evidence||
       evidence.jobId!==source.jobId||evidence.data.vendorId!==source.vendorId||evidence.data.issueId!==source.issueId)
      throw new ApiError('STALE_SOURCE',409,'The return and credit must have current matching supplier, job and order evidence');
    await c.query(`INSERT INTO roof_ops.return_credit_link(tenant_id,entity_id,case_id,case_version_id,credit_id,credit_version_id,actor_id,reference)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[ctx.tenantId,ctx.entityId,id,source.versionId,credit.id,v.versionId,ctx.subject,evidence.data.reference]);
    return {matched:true,replayed:false};
  });}catch(error){throw safeDatabaseError(error);}
}
