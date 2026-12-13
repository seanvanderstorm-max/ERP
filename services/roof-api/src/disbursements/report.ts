import type {PoolClient} from 'pg';
import type {V} from '../material-receipts/calculation.js';
import {mapRow} from '../records/repository.js';
import {acceptedReleaseClaims,releasedForBill} from './retainage-release.js';
import {payableCapacity} from '../payables/subcontract-retainage.js';
import {payableRetained} from '../payables/packet.js';
import {disbursementRecords,activeApPosting} from './packet.js';
/** Preparation view: payments, posted bills and vendor credits with reserved and remaining preparation capacity. Nothing here is a settled or cleared balance. */
export async function disbursementReport(c:PoolClient){const records=await disbursementRecords(c),applications=records.filter(r=>r.root.kind==='application'&&r.effective).map(r=>({id:r.id,state:r.root.state,...r.effective!.snapshot.data})),sum=(ls:V[])=>ls.reduce((n:bigint,l:V)=>n+BigInt(l.amountCents),0n),used=(fundingKind:string,id:string)=>applications.filter(a=>a.fundingKind===fundingKind&&a.fundingId===id).reduce((n,a)=>n+sum(a.allocations),0n),bills:V[]=[],credits:V[]=[],payments:V[]=[];
 const payables = await c.query("SELECT * FROM roof_ops.payable_record WHERE kind IN('bill','credit') AND effective_revision IS NOT NULL ORDER BY id");
 const releases = acceptedReleaseClaims(records,new Set(payables.rows.map(row=>row.id)));
 for (const raw of payables.rows) {
   const r = await payableRetained(c,mapRow(raw));
   const approved = r.effective!;
   const s = approved.snapshot, calc = s.packet.calculation;
   const posting = await activeApPosting(c,r.id,approved.versionId,approved.sha256);
   const total = BigInt(calc.totalCents), released = releasedForBill(releases,r.id), capacity = payableCapacity(calc) + released;
   const claimed = s.kind === 'bill'
     ? applications.reduce((n,a) => n + sum(a.allocations.filter((l:V) => l.billId === r.id)), 0n)
     : used('credit',r.id);
   const row = {id:r.id, versionId:approved.versionId, vendorId:calc.vendorId, vendorName:calc.vendorName,
     reference:calc.reference, documentDate:calc.documentDate, dueDate:calc.dueDate ?? null,
     ...(calc.subcontractRetainage ? {subcontractRetainage:calc.subcontractRetainage,
       releasedRetainageCents:released.toString(), outstandingRetainageCents:(BigInt(calc.subcontractRetainage.heldCents)-released).toString(),
       payableAfterReleaseCents:capacity.toString(),
       jobId:s.packet.source.effective.snapshot.jobId, branchId:s.packet.source.effective.snapshot.branchId} : {}),
     amountCents:(total < 0n ? -total : total).toString(), reservedPreparationCents:claimed.toString(),
     remainingPreparationCents:(capacity - claimed).toString(),
     sourceStatus:capacity < claimed ? 'over_applied_after_correction' : r.root.state !== 'accepted'
       ? 'pending_correction' : posting ? 'current_version_posted' : 'posting_not_current'};
   (s.kind === 'bill' ? bills : credits).push(row);
 }
 for(const r of records.filter(r=>r.root.kind==='payment'&&r.effective)){const s=r.effective!.snapshot,claimed=used('payment',r.id);payments.push({id:r.id,versionId:r.effective!.versionId,vendorId:s.data.vendorId,vendorName:s.packet.vendor?.name??null,reference:s.data.reference,paymentDate:s.data.paymentDate,method:s.data.method,amountCents:s.data.amountCents,reservedPreparationCents:claimed.toString(),remainingPreparationCents:(BigInt(s.data.amountCents)-claimed).toString(),sourceStatus:r.root.state==='accepted'?'accepted_reference':'pending_correction',bankClearanceVerified:false});}
 return {purpose:'supplier_payment_preparation_only',bookAuthority:'quickbooks',paymentReleased:false,bankClearanceVerified:false,billsSettled:false,creditsApplied:false,postedToLedger:false,financialEffect:'none',payments,bills,credits,applications:applications.map(a=>({id:a.id,state:a.state,reference:a.reference,vendorId:a.vendorId,fundingKind:a.fundingKind,fundingId:a.fundingId,allocations:a.allocations,status:a.state==='accepted'?'proposed_only':'pending_correction_claims_retained'}))};}
