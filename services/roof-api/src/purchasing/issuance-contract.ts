import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {exact} from '../estimates/calculation.js';
export type V=Record<string,any>;
export type SupplierPayload={schema:'roof-purchase-issue-v1';tenantId:string;entityId:string;branchId:string;issueId:string;identity:string;purchaseId:string;purchaseRevision:number;purchaseSha256:string;document:V};
export type SupplierReceipt={provider:string;mode:'synthetic'|'live';reference:string;identity:string;payloadSha256:string;status:'sent'|'acknowledged';occurredAt:string;signature:string};
export interface SupplierAdapter {
 readonly provider:string;readonly version:string;readonly mode:'synthetic'|'live';
 submit(payload:SupplierPayload,signal:AbortSignal):Promise<SupplierReceipt>;
 lookup(payload:SupplierPayload,signal:AbortSignal):Promise<SupplierReceipt|null>;
 verify(payload:SupplierPayload,receipt:SupplierReceipt):boolean;
}
export type IssuanceOptions={syntheticAuthorization?:boolean;adapter?:SupplierAdapter;timeoutMs?:number};
export const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
export function descriptor(adapter:SupplierAdapter){if(!adapter||![adapter.provider,adapter.version].every(v=>typeof v==='string'&&/^[-a-zA-Z0-9_.]{1,80}$/.test(v))||!['synthetic','live'].includes(adapter.mode))fail('ISSUANCE_DISABLED',503,'Valid supplier adapter contract required');return {provider:adapter.provider,version:adapter.version,mode:adapter.mode};}
export function supplierPayload(r:V,id:string,purchaseOrderNumber?:string):SupplierPayload {
 const document={...(purchaseOrderNumber?{purchaseOrderNumber}:{}),title:r.data.terms.title,currency:'USD',vendor:{name:r.source.vendor.data.name,email:r.source.vendor.data.email,address:r.source.vendor.data.address,terms:r.source.vendor.data.terms},jobNumber:r.source.job.number,destination:r.data.terms.destination,neededBy:r.data.terms.neededBy,lines:r.data.calculation.lines.map((l:V)=>({key:l.key,label:l.label,quantity:l.quantity,unit:l.unit,unitCost:l.unitCost,costCents:l.costCents})),subtotalCents:r.data.calculation.subtotalCents,taxCents:r.data.calculation.taxCents,chargeCents:r.data.calculation.chargeCents,chargeReason:r.data.terms.chargeReason,totalCents:r.data.calculation.totalCents};
 return {schema:'roof-purchase-issue-v1',tenantId:r.tenantId,entityId:r.entityId,branchId:r.branchId,issueId:id,identity:'roof-purchase:'+id,purchaseId:r.id,purchaseRevision:r.revision,purchaseSha256:proposalHash(r),document};
}
export function validateReceipt(payload:SupplierPayload,adapter:SupplierAdapter,r:SupplierReceipt){
 try{exact(r,['provider','mode','reference','identity','payloadSha256','status','occurredAt','signature']);if(r.provider!==adapter.provider||r.mode!==adapter.mode||r.identity!==payload.identity||r.payloadSha256!==proposalHash(payload)||!['sent','acknowledged'].includes(r.status)||typeof r.reference!=='string'||!r.reference.trim()||r.reference.length>200||typeof r.signature!=='string'||!r.signature||r.signature.length>1000||typeof r.occurredAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.occurredAt)||!Number.isFinite(Date.parse(r.occurredAt))||new Date(r.occurredAt).toISOString()!==r.occurredAt||!adapter.verify(payload,r))throw Error('Invalid');}
 catch{fail('SUPPLIER_RECEIPT_INVALID',503,'Supplier receipt could not be verified');}return r;
}
