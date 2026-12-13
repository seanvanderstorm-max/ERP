import type {PoolClient} from 'pg';
import {ApiError} from '../domain/errors.js';
import {purchaseOrderNumbers} from '../purchasing/po-numbers.js';

// Both the page display and full-register search follow the original issuing order.
export function orderReferences(source:string,branchParam:string){
  switch(source){
    case 'purchase_record':
      return `SELECT tenant_id,entity_id,id,id AS purchase_id FROM roof_ops.purchase_record WHERE branch_id=${branchParam} AND kind='order'`;
    case 'purchase_issue':
      return `SELECT tenant_id,entity_id,id,purchase_id FROM roof_ops.purchase_issue WHERE branch_id=${branchParam}`;
    case 'material_receipt':
      return `SELECT r.tenant_id,r.entity_id,r.id,i.purchase_id FROM roof_ops.material_receipt r
        JOIN roof_ops.purchase_issue i ON (i.tenant_id,i.entity_id,i.branch_id,i.id)=(r.tenant_id,r.entity_id,r.branch_id,r.issue_id)
        WHERE r.branch_id=${branchParam}`;
    case 'delivery_case':
      return `SELECT d.tenant_id,d.entity_id,d.id,i.purchase_id FROM roof_ops.delivery_case d
        JOIN roof_ops.material_receipt r ON (r.tenant_id,r.entity_id,r.branch_id,r.id)=(d.tenant_id,d.entity_id,d.branch_id,d.receipt_id)
        JOIN roof_ops.purchase_issue i ON (i.tenant_id,i.entity_id,i.branch_id,i.id)=(r.tenant_id,r.entity_id,r.branch_id,r.issue_id)
        WHERE d.branch_id=${branchParam}`;
  }
}

type Row = {recordId:string; purchaseOrderNumber?:string};
export async function attachOrderNumbers(c:PoolClient,branch:string,source:string,items:Row[]) {
  if (!items.length) return;
  const refs=orderReferences(source,'$2');
  if(!refs)return;
  const ids=[...new Set(items.map(i=>i.recordId))];
  const query=`SELECT id,purchase_id FROM (${refs}) ref WHERE id=ANY($1::uuid[])`;
  const references=(await c.query<{id:string;purchase_id:string}>(query,[ids,branch])).rows;
  if(references.length!==ids.length)throw new ApiError('PURCHASE_INTEGRITY',503,'The purchase order reference could not be verified.');
  const numbers=await purchaseOrderNumbers(c,[...new Set(references.map(r=>r.purchase_id))]);
  const byRecord=new Map(references.map(r=>[r.id,numbers.get(r.purchase_id)!]));
  for(const row of items)row.purchaseOrderNumber=byRecord.get(row.recordId)!;
}
