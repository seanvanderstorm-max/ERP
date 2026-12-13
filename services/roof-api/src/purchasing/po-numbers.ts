import type {PoolClient} from 'pg';
import {ApiError} from '../domain/errors.js';

export async function purchaseOrderNumbers(c:PoolClient,ids:string[]){
  if(!ids.length)return new Map<string,string>();
  const rows=(await c.query<{purchase_id:string;number:string}>(
    'SELECT purchase_id,number FROM roof_ops.purchase_order_number WHERE purchase_id=ANY($1::uuid[])',[ids])).rows;
  const numbers=new Map(rows.map(r=>[r.purchase_id,'PO-'+r.number.padStart(6,'0')]));
  if(ids.some(id=>!numbers.has(id)))throw new ApiError('PURCHASE_INTEGRITY',503,'A purchase order number is missing.');
  return numbers;
}

export async function withPurchaseOrderNumbers<T>(c:PoolClient,records:T[],id:(row:T)=>string){
  const numbers=await purchaseOrderNumbers(c,records.map(id));
  return records.map(row=>({...row,purchaseOrderNumber:numbers.get(id(row))!}));
}
