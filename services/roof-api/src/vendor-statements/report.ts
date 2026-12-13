import type {PoolClient} from 'pg';
import type {V} from '../material-receipts/calculation.js';
import {mapRow} from '../records/repository.js';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {apStatementJournals,paymentStatementJournals,vendorActivity} from './packet.js';
import {acceptedSupplierDeclaration,vendorStatementOpening} from './opening.js';

/** Today's live view is distinct from the independently reviewed and frozen statement records. */
export async function vendorStatementReport(c:PoolClient,ctx:RequestContext){
 const records=(await c.query('SELECT * FROM roof_ops.vendor_statement_record ORDER BY created_at,id')).rows.map(mapRow) as V[],ap=await apStatementJournals(c),payments=await paymentStatementJournals(c),today=new Date().toISOString().slice(0,10),ids=new Set<string>(),decl=await acceptedSupplierDeclaration(c);
 if(decl)requireGrant(ctx,'openings:read');
 for(const j of ap.rows)for(const l of j.payload.rows)if(l.vendorId)ids.add(l.vendorId);
 for(const j of payments.rows)if(j.payload.vendor?.id)ids.add(j.payload.vendor.id);
 for(const x of decl?.packet.vendors??[])ids.add(x.vendorId);
 const names=new Map((await c.query("SELECT id,data->>'name' name FROM roof_ops.purchase_record WHERE kind='vendor' AND id=ANY($1::uuid[])",[[...ids]])).rows.map(r=>[r.id,r.name]));
 const vendors=[...ids].sort().map(id=>{const v=vendorActivity(id,today,ap,payments),opening=vendorStatementOpening(decl,id,today,v.balances,ap,payments),accepted=records.filter(r=>r.state==='accepted'&&r.data.vendorId===id);return {vendorId:id,vendorName:names.get(id)??null,...v.balances,controlMatched:v.control.matched,controlDifferenceCents:v.control.differenceCents,billCount:v.bills.length,creditCount:v.credits.length,acceptedStatements:accepted.length,latestAcceptedCutoff:accepted.map(r=>r.data.cutoff).sort().at(-1)??null,openingBalanceKnown:opening.applied===true,opening,reconciled:false};});
 return {purpose:'synthetic_supplier_statement',bookAuthority:'quickbooks',productionPosting:false,openingBalancesEstablished:vendors.some(x=>x.openingBalanceKnown),financialStatementsReconciled:false,deliveryEnabled:false,paymentReleased:false,bankClearanceVerified:false,asOf:today,recordCount:records.length,acceptedCount:records.filter(r=>r.state==='accepted').length,inReviewCount:records.filter(r=>r.state==='in_review').length,vendors,records:records.map(r=>({id:r.id,kind:r.kind,state:r.state,title:r.data.title,vendorId:r.data.vendorId,cutoff:r.data.cutoff,revision:r.revision,preparedBy:r.preparedBy,reviewedBy:r.reviewedBy,basisSha256:r.packet.basisSha256,controlMatched:r.packet.control.matched,apMovementCents:r.packet.balances.apMovementCents}))};
}
