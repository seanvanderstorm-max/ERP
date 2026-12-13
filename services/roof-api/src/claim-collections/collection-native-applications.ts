import type {PoolClient} from 'pg';
import {uuidPattern} from '../auth/context.js';
import {normalizeReceiptPayer,requireUsablePayerStage} from '../cash/payer.js';
import {acceptedVersion} from '../cash/payer-split.js';
import {ApiError} from '../domain/errors.js';
import type {V} from '../material-receipts/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {payeeKey} from './mortgage-endorsements.js';

type Cursor={applicationId:string;invoiceId:string};
const sourceKeys=['applicationId','applicationVersionId','invoiceId','invoiceVersionId','receiptId','receiptVersionId'];
function unavailable(fresh:boolean):never{
  if(fresh)throw new ApiError('COLLECTION_APPLICATION_CONFLICT',409,'Choose an accepted receipt application on this job.');
  throw new ApiError('COLLECTION_APPLICATION_INTEGRITY',503,'The retained receipt application could not be verified.');
}
function positive(value:unknown):value is string{
  return typeof value==='string'&&/^[1-9]\d{0,17}$/.test(value);
}

/** Resolve original accepted versions even if a later cash correction is in progress. */
export async function nativeApplication(c:PoolClient,job:V,source:V,fresh:boolean):Promise<V>{
  if(source?.kind!=='roofus'||sourceKeys.some(key=>typeof source[key]!=='string'||!uuidPattern.test(source[key])))
    return unavailable(fresh);
  const {rows:[row]}=await c.query(`SELECT v.*,r.state AS current_state,r.revision AS current_revision,
    r.effective_revision AS current_accepted,(r.data=v.snapshot->'data' AND r.packet=v.snapshot->'packet') AS agrees
    FROM roof_ops.cash_version v
    JOIN roof_ops.cash_record r ON (r.tenant_id,r.entity_id,r.id)=(v.tenant_id,v.entity_id,v.record_id)
    WHERE r.kind='application' AND r.tenant_id=$1 AND r.entity_id=$2 AND r.id=$3 AND v.id=$4`,
    [job.tenantId,job.entityId,source.applicationId,source.applicationVersionId]);
  if(!row||row.action!=='accept')return unavailable(fresh);
  const app=row.snapshot;
  if(!app||proposalHash(app)!==row.snapshot_sha256||app.kind!=='application'||app.id!==row.record_id||
    app.state!=='accepted'||app.revision!==row.number||app.effectiveRevision!==row.number||
    app.tenantId!==job.tenantId||app.entityId!==job.entityId)return unavailable(false);
  if(fresh&&(row.current_state!=='accepted'||row.current_revision!==row.number||row.current_accepted!==row.number))
    return unavailable(true);
  if(fresh&&!row.agrees)return unavailable(false);
  const data=app.data,packet=app.packet;
  if(data.customerId!==job.customerId||packet.customer.id!==job.customerId||data.fundingKind!=='receipt')
    return unavailable(fresh);
  const invoice=packet.invoices.find((pin:V)=>pin.id===source.invoiceId);
  if(!invoice||invoice.job?.id!==job.id||invoice.job?.branchId!==job.branchId||
    invoice.versionId!==source.invoiceVersionId||data.fundingId!==source.receiptId||data.fundingVersionId!==source.receiptVersionId)
    return unavailable(fresh);
  const funding=packet.funding,lines=data.allocations.filter((line:V)=>line.invoiceId===invoice.id);
  if(lines.length!==1||lines[0].invoiceVersionId!==invoice.versionId||invoice.customerId!==job.customerId||
    funding?.kind!=='receipt'||funding.id!==data.fundingId||funding.versionId!==data.fundingVersionId||funding.customerId!==job.customerId)
    return unavailable(false);
  const scope={tenantId:job.tenantId,entityId:job.entityId};
  const bill=await acceptedVersion(c,scope,'invoice',invoice);
  const receipt=await acceptedVersion(c,scope,'receipt',funding);
  const applied=lines[0].amountCents,receiptAmount=receipt.data.amountCents,billed=bill.packet.calculation.totalCents;
  if(bill.packet.job.id!==job.id||bill.packet.job.branchId!==job.branchId||bill.packet.customer.id!==job.customerId||
    receipt.data.customerId!==job.customerId||receipt.packet.customer.id!==job.customerId||funding.amountCents!==receiptAmount||
    !positive(applied)||!positive(receiptAmount)||!positive(billed)||BigInt(applied)>BigInt(receiptAmount)||BigInt(applied)>BigInt(billed))
    return unavailable(false);
  if(!receipt.data.payer)return unavailable(fresh);
  const payer=normalizeReceiptPayer(receipt.data.payer);
  requireUsablePayerStage(receipt.data);
  return {source:{kind:'roofus',applicationId:app.id,applicationVersionId:row.id,invoiceId:bill.id,invoiceVersionId:invoice.versionId,
    receiptId:receipt.id,receiptVersionId:funding.versionId},sourceSystem:'RoofUs',accountReference:job.entityId,
    invoiceReference:bill.data.reference,invoiceDate:bill.data.documentDate,invoiceCents:billed,
    receiptReference:receipt.data.reference,receiptTrace:receipt.data.externalReference,receiptDate:receipt.data.receiptDate,receiptCents:receiptAmount,
    payerRole:payer.role,payerName:payer.name,applicationReference:data.reference,applicationDate:data.applicationDate,appliedCents:applied,
    sourceStatus:'accepted_preparation',bankClearanceVerified:false};
}

const candidatesSql=`SELECT r.id AS "applicationId",v.id AS "applicationVersionId",line->>'id' AS "invoiceId",
    line->>'versionId' AS "invoiceVersionId",receipt.record_id AS "receiptId",receipt.id AS "receiptVersionId",
    receipt.snapshot#>>'{data,externalReference}' AS "receiptTrace",receipt.snapshot#>>'{data,reference}' AS "receiptReference",
    line->>'reference' AS "invoiceReference"
    FROM roof_ops.cash_record r JOIN roof_ops.cash_version v
      ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision)
    JOIN roof_ops.cash_version receipt ON receipt.tenant_id=r.tenant_id AND receipt.entity_id=r.entity_id
      AND receipt.id=(v.snapshot#>>'{packet,funding,versionId}')::uuid
    CROSS JOIN LATERAL jsonb_array_elements(v.snapshot#>'{packet,invoices}') AS line
    WHERE r.tenant_id=$1 AND r.entity_id=$2 AND r.kind='application' AND r.state='accepted'
      AND v.action='accept' AND v.snapshot#>>'{data,fundingKind}'='receipt'
      AND v.snapshot#>>'{data,customerId}'=$3 AND line#>>'{job,id}'=$4 AND line#>>'{job,branchId}'=$5`;
const jobParams=(job:V)=>[job.tenantId,job.entityId,job.customerId,job.id,job.branchId];
export async function nativeApplicationRows(c:PoolClient,job:V,after:Cursor|null,limit:number,role='carrier'):Promise<V[]>{
  if(!Number.isSafeInteger(limit)||limit<1||!['carrier','homeowner','other'].includes(role)||
    (after&&(!uuidPattern.test(after.applicationId)||!uuidPattern.test(after.invoiceId))))
    throw new ApiError('INVALID_REQUEST',400,'Invalid receipt application cursor, role or page size.');
  // Page by application and invoice together. One accepted application can fund several jobs.
  const {rows}=await c.query(candidatesSql+` AND receipt.snapshot#>>'{data,payer,role}'=$6
      AND ($7::uuid IS NULL OR (r.id,(line->>'id')::uuid)>($7::uuid,$8::uuid))
    ORDER BY r.id,(line->>'id')::uuid LIMIT $9`,
    [...jobParams(job),role,after?.applicationId??null,after?.invoiceId??null,limit]);
  const items:V[]=[];
  for(const row of rows)items.push(await nativeApplication(c,job,{kind:'roofus',...row},true));
  return items;
}

export async function nativeApplicationCounterparts(c:PoolClient,job:V,candidates:V[]):Promise<V[]>{
  if(!candidates.length)return [];
  const fields=['receiptTrace','receiptReference','invoiceReference'];
  const keys=fields.map(field=>new Set(candidates.map(row=>payeeKey(row[field]))));
  // Narrow the search before reading each retained evidence chain. Let JavaScript
  // compare non-ASCII identifiers so a database collation cannot miss an alias.
  const clauses=fields.map((field,index)=>{
    const column='"'+field+'"';
    return `(lower(trim(regexp_replace(normalize(${column},NFKC),'[[:space:]]+',' ','g')))=ANY($${index+6}::text[]) OR octet_length(${column})<>char_length(${column}))`;
  });
  const {rows}=await c.query(`SELECT * FROM (${candidatesSql}
    AND receipt.snapshot#>>'{data,payer,role}' IN ('carrier','homeowner','other')) eligible
    WHERE ${clauses.join(' OR ')} ORDER BY "applicationId","invoiceId"`,
    [...jobParams(job),...keys.map(set=>[...set])]);
  const matches:V[]=[];
  for(const row of rows){
    if(fields.some((field,index)=>keys[index]!.has(payeeKey(row[field]))))
      matches.push(await nativeApplication(c,job,{kind:'roofus',...row},true));
  }
  return matches;
}
