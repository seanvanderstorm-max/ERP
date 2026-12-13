import type {PoolClient} from 'pg';
import {uuidPattern} from '../auth/context.js';
import {acceptedVersion} from '../cash/payer-split.js';
import {ApiError} from '../domain/errors.js';
import type {V} from '../material-receipts/calculation.js';

function unavailable(fresh:boolean):never{
  if(fresh)throw new ApiError('COLLECTION_INVOICE_CONFLICT',409,'Choose a current accepted invoice from this job.');
  throw new ApiError('COLLECTION_INVOICE_INTEGRITY',503,'The retained invoice evidence could not be verified.');
}

export async function nativeInvoice(c:PoolClient,job:V,source:V,fresh:boolean):Promise<V>{
  if(source?.kind!=='roofus'||!uuidPattern.test(source.invoiceId)||!uuidPattern.test(source.invoiceVersionId))
    return unavailable(fresh);
  // The issued invoice is usable before the first receipt or payer allocation exists.
  const {rows:[row]}=await c.query(`SELECT v.snapshot_sha256,v.number,v.action,r.state,r.effective_revision,r.revision,
      r.data=v.snapshot->'data' AND r.packet=v.snapshot->'packet' AS agrees
    FROM roof_ops.billing_record r JOIN roof_ops.billing_version v
      ON (v.tenant_id,v.entity_id,v.record_id)=(r.tenant_id,r.entity_id,r.id)
    WHERE r.tenant_id=$1 AND r.entity_id=$2 AND r.kind='invoice' AND r.id=$3 AND v.id=$4
      AND v.snapshot#>>'{packet,job,id}'=$5 AND v.snapshot#>>'{packet,job,branchId}'=$6
      AND v.snapshot#>>'{packet,customer,id}'=$7`,[job.tenantId,job.entityId,source.invoiceId,source.invoiceVersionId,job.id,job.branchId,job.customerId]);
  if(!row||row.action!=='accept')return unavailable(fresh);
  if(fresh&&(row.state!=='accepted'||row.revision!==row.number||row.effective_revision!==row.number))return unavailable(true);
  if(fresh&&!row.agrees)return unavailable(false);
  const pin={id:source.invoiceId,versionId:source.invoiceVersionId,sha256:row.snapshot_sha256};
  const invoice=await acceptedVersion(c,{tenantId:job.tenantId,entityId:job.entityId},'invoice',pin);
  const invoiceCents=invoice.packet.calculation.totalCents;
  if(invoice.packet.currency!=='USD'||typeof invoiceCents!=='string'||!/^[1-9]\d{0,17}$/.test(invoiceCents))
    return unavailable(false);
  return {source:{kind:'roofus',invoiceId:pin.id,invoiceVersionId:pin.versionId},sourceSystem:'RoofUs',accountReference:job.entityId,
    invoiceReference:invoice.data.reference,invoiceDate:invoice.data.documentDate,invoiceCents,sourceStatus:'accepted_preparation'};
}

export async function nativeInvoiceRows(c:PoolClient,job:V,afterId:string|null,limit:number):Promise<V[]>{
  if((afterId!==null&&!uuidPattern.test(afterId))||!Number.isSafeInteger(limit)||limit<1)
    throw new ApiError('INVALID_REQUEST',400,'Invalid invoice cursor or page size.');
  const {rows}=await c.query(`SELECT r.id AS "invoiceId",v.id AS "invoiceVersionId"
    FROM roof_ops.billing_record r JOIN roof_ops.billing_version v
      ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision)
    WHERE r.tenant_id=$1 AND r.entity_id=$2 AND r.kind='invoice' AND r.state='accepted' AND v.action='accept'
      AND v.snapshot#>>'{packet,job,id}'=$3 AND v.snapshot#>>'{packet,job,branchId}'=$4 AND v.snapshot#>>'{packet,customer,id}'=$5
      AND ($6::uuid IS NULL OR r.id>$6::uuid) ORDER BY r.id LIMIT $7`,
    [job.tenantId,job.entityId,job.id,job.branchId,job.customerId,afterId,limit]);
  const items:V[]=[];
  for(const row of rows)items.push(await nativeInvoice(c,job,{kind:'roofus',...row},true));
  return items;
}
