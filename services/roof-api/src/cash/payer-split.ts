import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {billingRetained} from '../billing/packet.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import type {V} from '../material-receipts/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {mapRow} from '../records/repository.js';
import {cashRetained} from './packet.js';
import {normalizeReceiptPayer,requireUsablePayerStage} from './payer.js';
import {collectionJobAccess} from '../claim-collections/collection-job-journal.js';
import {invoiceHistory} from '../claim-collections/collection-invoice-payers.js';
import {reviewPayerResponsibility} from './review-payer-responsibility.js';
import {cashMember} from './service.js';

const integrity=():never=>{throw new ApiError('CASH_SPLIT_INTEGRITY',503,'Invoice payer evidence is inconsistent');};
function cents(value:unknown){
  if(typeof value!=='string'||!/^\d{1,18}$/.test(value))return integrity();
  return BigInt(value);
}
export async function acceptedVersion(c:PoolClient,ctx:Pick<RequestContext,'tenantId'|'entityId'>,kind:'receipt'|'credit'|'invoice',pin:V){
  const table=kind==='receipt'?'cash_version':'billing_version';
  const v=(await c.query(`SELECT * FROM roof_ops.${table} WHERE id=$1 AND record_id=$2`,[pin.versionId,pin.id])).rows[0];
  const s=v?.snapshot;
  if(!v||v.action!=='accept'||!s||s.state!=='accepted'||s.id!==pin.id||s.kind!==kind||s.tenantId!==ctx.tenantId||
     s.entityId!==ctx.entityId||s.revision!==v.number||s.effectiveRevision!==v.number||
     v.snapshot_sha256!==pin.sha256||proposalHash(s)!==pin.sha256)return integrity();
  return s;
}

export function invoicePayerSplit(pool:Pool,ctx:RequestContext,id:string,review?:{version:string;source:string}){
  return withScope(pool,ctx,c=>scopedInvoicePayerSplit(c,ctx,id,review));
}
export async function scopedInvoicePayerSplit(c:PoolClient,ctx:RequestContext,id:string,review?:{version:string;source:string}){
    const now=await cashMember(c,ctx,'cash:read');
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
    const raw=(await c.query("SELECT * FROM roof_ops.billing_record WHERE id=$1 AND kind='invoice' FOR SHARE",[id])).rows[0];
    if(!raw)throw new ApiError('NOT_FOUND',404,'Invoice not found');
    const invoice=await billingRetained(c,mapRow(raw)),accepted=invoice.effective;
    if(!accepted)throw new ApiError('CASH_INVOICE_UNACCEPTED',409,'The invoice needs an accepted version for payer review');
    const s=await acceptedVersion(c,ctx,'invoice',{id,versionId:accepted.versionId,sha256:accepted.sha256});
    const {customer,job}=s.packet;
    requireGrant(now,'billing:read',job.branchId);
    if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[job.branchId])).rowCount||
       !(await c.query('SELECT id FROM roof_ops.job WHERE id=$1 AND branch_id=$2 AND customer_id=$3 FOR SHARE',[job.id,job.branchId,customer.id])).rowCount||
       !(await c.query('SELECT id FROM roof_ops.customer WHERE id=$1 AND disabled_at IS NULL FOR SHARE',[customer.id])).rowCount)
      throw new ApiError('CASH_SPLIT_SCOPE',403,'Current invoice customer, job and active branch access are required');
    const invoiceAmount=cents(s.packet.calculation.totalCents);
    const amounts={carrier:0n,homeowner:0n,other:0n,unattributed:0n,credit:0n};
    const allocations:V[]=[];
    // Accepted allocations are retained across corrections. Check both copies so
    // missing history cannot silently make an existing invoice reservation disappear.
    const apps=(await c.query(`SELECT r.* FROM roof_ops.cash_record r LEFT JOIN roof_ops.cash_version v
      ON v.tenant_id=r.tenant_id AND v.entity_id=r.entity_id AND v.record_id=r.id AND v.number=r.effective_revision
      WHERE r.kind='application' AND r.effective_revision IS NOT NULL
      AND ((v.snapshot->'data'->'allocations') @> $1::jsonb OR (r.data->'allocations') @> $1::jsonb)
      ORDER BY r.id`,[JSON.stringify([{invoiceId:id}])])).rows;
    for(const row of apps){
      const app=await cashRetained(c,mapRow(row)),ea=app.effective??integrity();
      const a=ea.snapshot,d=a.data,line=d.allocations.filter((l:V)=>l.invoiceId===id);
      if(a.id!==row.id||a.tenantId!==now.tenantId||a.entityId!==now.entityId||a.kind!=='application')return integrity();
      if(!line.length&&app.root.state!=='accepted')continue; // First proposed on a pending correction.
      if(d.customerId!==customer.id||a.packet.customer.id!==customer.id||line.length!==1)return integrity();
      const allocation=line[0],amount=cents(allocation.amountCents),pin=a.packet.invoices.find((i:V)=>i.id===id);
      if(amount<=0n||!pin||pin.versionId!==allocation.invoiceVersionId||pin.customerId!==customer.id||
         pin.job?.id!==job.id||pin.job?.branchId!==job.branchId)return integrity();
      const originalInvoice=await acceptedVersion(c,now,'invoice',pin);
      if(originalInvoice.packet.customer.id!==customer.id||originalInvoice.packet.job.id!==job.id)return integrity();
      const funding=a.packet.funding,kind=d.fundingKind;
      if(!['credit','receipt'].includes(kind)||funding?.kind!==kind||funding.id!==d.fundingId||
         funding.versionId!==d.fundingVersionId||funding.customerId!==customer.id)return integrity();
      const source=await acceptedVersion(c,now,kind,funding);
      if(source.packet.customer.id!==customer.id)return integrity();
      const cash=kind==='receipt',table=cash?'cash_record':'billing_record';
      const currentRaw=(await c.query(`SELECT * FROM roof_ops.${table} WHERE id=$1`,[funding.id])).rows[0];
      if(!currentRaw||currentRaw.kind!==kind)return integrity();
      const current=await (cash?cashRetained:billingRetained)(c,mapRow(currentRaw));
      if(!current.effective||current.effective.snapshot.packet.customer.id!==customer.id)return integrity();
      let payer=null;
      if(cash){
        if(source.data.customerId!==customer.id||amount>cents(source.data.amountCents))return integrity();
        if(Object.hasOwn(source.data,'payer')){
          try {payer=normalizeReceiptPayer(source.data.payer);requireUsablePayerStage(source.data);}
          catch {return integrity();}
        }
        amounts[payer?(payer.role as 'carrier'|'homeowner'|'other'):'unattributed']+=amount;
      }else{
        if(source.data.invoiceId!==id)return integrity();
        amounts.credit+=amount;
      }
      allocations.push({applicationId:app.id,applicationVersionId:ea.versionId,receiptDate:cash?source.data.receiptDate:null,applicationReference:d.reference,applicationDate:d.applicationDate,applicationState:app.root.state,
        fundingKind:kind,fundingId:funding.id,fundingVersionId:funding.versionId,receiptReference:cash?source.data.reference:null,
        payer,amountCents:amount.toString(),invoiceVersionId:pin.versionId,
        isCurrentInvoiceVersion:invoice.root.state==='accepted'&&pin.versionId===accepted.versionId,
        isCurrentFundingVersion:current.root.state==='accepted'&&current.effective.versionId===funding.versionId});
    }
    const reserved=Object.values(amounts).reduce((a,b)=>a+b,0n);
    if(reserved>invoiceAmount)return integrity();
    let reviewedPayers=null;
    if(review){
      const access=await collectionJobAccess(c,ctx,job.id),{item}=await invoiceHistory(c,access.job,review.source);
      if(invoice.root.state!=='accepted'||accepted.versionId!==review.version||item.status!=='verified'||item.record.source.kind!=='roofus'||
         item.record.source.invoiceId!==id||item.record.source.invoiceVersionId!==review.version)throw new ApiError('CASH_PAYER_REVIEW_CHANGED',409,'Reopen the verified invoice and payer statement.');
      reviewedPayers=reviewPayerResponsibility(item,allocations);
    }
    return {...(review?{reviewedPayers}:{}),invoice:{id,versionId:accepted.versionId,reference:s.data.reference,customerId:customer.id,customerName:customer.name,
      amountCents:invoiceAmount.toString(),state:invoice.root.state},
      totals:{carrierCents:amounts.carrier.toString(),homeownerCents:amounts.homeowner.toString(),otherCents:amounts.other.toString(),
        unattributedCents:amounts.unattributed.toString(),creditCents:amounts.credit.toString(),reservedCents:reserved.toString(),
        remainingCents:(invoiceAmount-reserved).toString()},allocations,financialEffect:'none',bankClearanceVerified:false};
}
