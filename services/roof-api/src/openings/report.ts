import type {PoolClient} from 'pg';
import type {V} from '../material-receipts/calculation.js';
import {mapRow} from '../records/repository.js';
import {cashShadowJournals} from '../cash-shadow/packet.js';
import {arJournals} from '../statements/packet.js';
import {openingOverlap} from './overlap.js';
/** Entity-wide view: the opening declaration records and the one accepted declaration, if any. Live overlap is recomputed so shadow activity dated on or before the accepted as-of date is surfaced, never silently ignored. */
export async function openingReport(c:PoolClient){const records=(await c.query('SELECT * FROM roof_ops.opening_record ORDER BY created_at,id')).rows.map(mapRow) as V[],acceptedRow=records.find(r=>r.state==='accepted')??null;let accepted:V|null=null,overlapAfterAcceptance:V[]=[];
 if(acceptedRow){const p=acceptedRow.packet;accepted={id:acceptedRow.id,title:acceptedRow.data.title,asOf:p.asOf,revision:acceptedRow.revision,preparedBy:acceptedRow.preparedBy,reviewedBy:acceptedRow.reviewedBy,basisSha256:p.basisSha256,customers:p.customers,totals:p.totals,control:p.control};overlapAfterAcceptance=openingOverlap(new Set<string>(p.customers.map((x:V)=>x.customerId)),p.asOf,await arJournals(c),await cashShadowJournals(c));}
 return {purpose:'synthetic_opening_balance_declaration',bookAuthority:'quickbooks',productionPosting:false,openingBalancesPostedToLedger:false,statementsUseOpenings:true,financialStatementsReconciled:false,deliveryEnabled:false,recordCount:records.length,acceptedCount:records.filter(r=>r.state==='accepted').length,inReviewCount:records.filter(r=>r.state==='in_review').length,accepted,overlapAfterAcceptance,records:records.map(r=>({id:r.id,kind:r.kind,state:r.state,title:r.data.title,asOf:r.data.asOf,revision:r.revision,preparedBy:r.preparedBy,reviewedBy:r.reviewedBy,basisSha256:r.packet.basisSha256,controlMatched:r.packet.control.matched,arOpeningCents:r.packet.totals.arOpeningCents,overlapCount:r.packet.overlap.length}))};}
