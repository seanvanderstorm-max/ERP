import type {PoolClient} from 'pg';
import type {V} from '../material-receipts/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {fail} from '../purchasing/issuance-contract.js';
import {supplierOverlap} from '../openings/supplier.js';

export type SupplierDeclaration={versionId:string;sha256:string;packet:V};
export const noOpening=()=>({applied:false,reason:'no_accepted_declaration'});
const n=(v:unknown)=>BigInt(String(v??'0'));
export async function acceptedSupplierDeclaration(c:PoolClient):Promise<SupplierDeclaration|null>{
 const r=(await c.query("SELECT id,effective_revision FROM roof_ops.opening_record WHERE state='accepted' AND kind='supplier_opening'")).rows[0];
 if(!r)return null;
 if(!r.effective_revision)fail('VENDOR_STATEMENT_INTEGRITY',503,'Supplier opening has no independent acceptance');
 return supplierDeclarationVersion(c,r.id,r.effective_revision,'number');
}
export async function supplierDeclarationVersion(c:PoolClient,key:string,at:number|string,by:'number'|'id'):Promise<SupplierDeclaration>{
 const v=(await c.query(by==='number'?'SELECT * FROM roof_ops.opening_version WHERE record_id=$1 AND number=$2':'SELECT * FROM roof_ops.opening_version WHERE id=$1 AND $2::text IS NOT NULL',[key,at])).rows[0];
 if(!v||v.action!=='accept'||v.snapshot?.state!=='accepted'||v.snapshot?.kind!=='supplier_opening'||v.snapshot.effectiveRevision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256)fail('VENDOR_STATEMENT_INTEGRITY',503,'Accepted supplier opening history is missing or altered');
 return {versionId:v.id,sha256:v.snapshot_sha256,packet:v.snapshot.packet};
}

/** Declared opening figures remain separate from retained bill and payment allocation rows. */
export function vendorStatementOpening(decl:SupplierDeclaration|null,vendorId:string,cutoff:string,balances:V,ap:{rows:V[]},payments:{rows:V[]}):V{
 if(!decl)return noOpening();
 const p=decl.packet,base={declarationVersionId:decl.versionId,declarationSha256:decl.sha256,declarationBasisSha256:p.basisSha256,asOf:p.asOf},row=p.vendors.find((x:V)=>x.vendorId===vendorId);
 if(!row)return {...base,applied:false,reason:'vendor_not_declared'};
 if(p.asOf>cutoff)return {...base,applied:false,reason:'declaration_after_cutoff'};
 const overlaps=supplierOverlap(new Set([vendorId]),p.asOf,ap),byId=new Map(payments.rows.map(j=>[j.id,j]));
 // Even offsetting historical payments overlap: an opening must precede retained movement, rather than silently count it twice.
 const paymentVendor=(j:V,seen=new Set<string>()):string|null=>{const own=j.payload.vendor?.id??j.payload.rows?.find((l:V)=>l.vendorId)?.vendorId;if(own)return own;if(!j.target_id||seen.has(j.id))return null;seen.add(j.id);const target=byId.get(j.target_id);return target?paymentVendor(target,seen):null;};
 for(const j of payments.rows)if(j.payload.accountingDate<=p.asOf){const party=paymentVendor(j);if(party===vendorId||!party)overlaps.push({ledger:'payment',id:j.id,vendorId:party,kind:j.kind,accountingDate:j.payload.accountingDate,sha256:j.sha256,...(!party?{unresolvedVendor:true}:{})});}
 if(overlaps.length)return {...base,applied:false,reason:'activity_on_or_before_declaration_date',overlapCount:overlaps.length};
 return {...base,applied:true,reason:'declared_opening_applied',declared:{billsOpenCents:row.billsOpenCents,vendorCreditsCents:row.vendorCreditsCents,prepaymentsCents:row.prepaymentsCents,apOpeningCents:row.apOpeningCents},lines:p.lines.filter((l:V)=>l.vendorId===vendorId),movementCents:balances.apMovementCents,closingApCents:(n(row.apOpeningCents)+n(balances.apMovementCents)).toString(),closingUnappliedPaymentsCents:(n(row.prepaymentsCents)+n(balances.unappliedPaymentsCents)).toString()};
}
