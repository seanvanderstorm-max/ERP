import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';

// Normalize both operands in PostgreSQL to apply the same database collation on each write.
const canonical=(sql:string)=>`lower(regexp_replace(trim(normalize(${sql}, NFKC)),'[[:space:]]+',' ','g'))`;
export async function ensureUniqueInvoiceLine(c:PoolClient,ctx:RequestContext,system:string,line:string){
  const found=await c.query(`SELECT 1 FROM roof_ops.service_commercial_event e
    WHERE e.tenant_id=$1 AND e.entity_id=$2 AND e.kind='invoice_observed'
      AND e.event#>>'{values,system}'=$3 AND ${canonical("e.event#>>'{values,invoiceRef}'")}=${canonical('$4::text')} LIMIT 1`,
    [ctx.tenantId,ctx.entityId,system,line]);
  if(found.rowCount)throw new ApiError('INVALID_REQUEST',400,'That external invoice line already has an allocation.');
}

export async function ensureUniqueCreditLine(c:PoolClient,ctx:RequestContext,system:string,line:string){
  const found=await c.query(`SELECT 1 FROM roof_ops.service_commercial_event cr
    JOIN roof_ops.service_commercial_event inv ON (inv.tenant_id,inv.entity_id,inv.ticket_id,inv.id)=
      (cr.tenant_id,cr.entity_id,cr.ticket_id,(cr.event#>>'{values,invoice}')::uuid) AND inv.kind='invoice_observed'
    WHERE cr.tenant_id=$1 AND cr.entity_id=$2 AND cr.kind='credit_observed'
      AND inv.event#>>'{values,system}'=$3 AND ${canonical("cr.event#>>'{values,creditRef}'")}=${canonical('$4::text')} LIMIT 1`,
    [ctx.tenantId,ctx.entityId,system,line]);
  if(found.rowCount)throw new ApiError('INVALID_REQUEST',400,'That external credit memo line already has an allocation.');
}
