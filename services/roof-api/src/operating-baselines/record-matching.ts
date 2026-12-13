import {ApiError} from '../domain/errors.js';
import {orderReferences} from './order-reference.js';

export function recordSearchTerm(value:unknown){
  if(value!==undefined&&(typeof value!=='string'||value.length>200||/[\u0000-\u001f\u007f]/.test(value)))
    throw new ApiError('INVALID_REQUEST',400,'Use up to 200 characters of plain text to find a record.');
  return typeof value==='string'?value.trim():'';
}

export function matchingRecords(source:'grouped'|'contributors',recordType:string,search:string,args:(string|number|Date|null)[]){
  if(!search)return 'SELECT * FROM '+source;
  const term='$'+args.push(search)+'::text';
  const contains=(column:string)=>`strpos(lower(${column}),lower(${term}))>0`;
  const criteria=[contains('g.label'),contains('g."recordId"::text')];
  const refs=orderReferences(recordType,'$1');
  let join='';
  if(refs){
    join=`LEFT JOIN (${refs}) ref ON ref.id=g."recordId"
          LEFT JOIN roof_ops.purchase_order_number po USING(tenant_id,entity_id,purchase_id)`;
    criteria.push(contains("('PO-'||lpad(po.number::text,greatest(6,length(po.number::text)),'0'))"));
  }
  return `SELECT g.* FROM ${source} g ${join} WHERE ${criteria.join(' OR ')}`;
}
