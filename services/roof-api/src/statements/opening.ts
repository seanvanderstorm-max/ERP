import type {PoolClient} from 'pg';
import type {V} from '../material-receipts/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {fail} from '../purchasing/issuance-contract.js';
import {openingOverlap} from '../openings/overlap.js';
const n=(v:unknown)=>BigInt(String(v??'0')),s=(v:bigint)=>v.toString();
export type Declaration={versionId:string;sha256:string;packet:V};
export const noOpening=()=>({applied:false,reason:'no_accepted_declaration'});
/** The single currently accepted declaration, read from its immutable accept version and verified by hash. */
export async function acceptedDeclaration(c:PoolClient):Promise<Declaration|null>{const r=(await c.query("SELECT id,effective_revision FROM roof_ops.opening_record WHERE state='accepted' AND kind='opening_balance'")).rows[0];if(!r)return null;if(!r.effective_revision)fail('STATEMENT_INTEGRITY',503,'Accepted declaration has no independent acceptance');return declarationVersion(c,r.id,r.effective_revision,'number');}
export async function declarationVersion(c:PoolClient,key:string,at:number|string,by:'number'|'id'):Promise<Declaration>{const v=(await c.query(by==='number'?'SELECT * FROM roof_ops.opening_version WHERE record_id=$1 AND number=$2':'SELECT * FROM roof_ops.opening_version WHERE id=$1 AND $2::text IS NOT NULL',[key,at])).rows[0];if(!v||v.action!=='accept'||v.snapshot?.state!=='accepted'||v.snapshot?.kind!=='opening_balance'||proposalHash(v.snapshot)!==v.snapshot_sha256)fail('STATEMENT_INTEGRITY',503,'Accepted declaration history is missing or altered');return {versionId:v.id,sha256:v.snapshot_sha256,packet:v.snapshot.packet};}
/** Pure: the declared opening for one customer beside retained movement. Nothing is merged into allocation rows. */
export function statementOpening(decl:Declaration|null,customerId:string,cutoff:string,balances:V,ar:{rows:V[]},cash:{rows:V[]}):V{if(!decl)return noOpening();const p=decl.packet,base={declarationVersionId:decl.versionId,declarationSha256:decl.sha256,declarationBasisSha256:p.basisSha256,asOf:p.asOf},row=p.customers.find((x:V)=>x.customerId===customerId);
 if(!row)return {...base,applied:false,reason:'customer_not_declared'};if(p.asOf>cutoff)return {...base,applied:false,reason:'declaration_after_cutoff'};
 const overlap=openingOverlap(new Set([customerId]),p.asOf,ar,cash);if(overlap.length)return {...base,applied:false,reason:'activity_on_or_before_declaration_date',overlapCount:overlap.length};
 return {...base,applied:true,reason:'declared_opening_applied',declared:{invoicesOpenCents:row.invoicesOpenCents,unappliedCreditsCents:row.unappliedCreditsCents,unappliedReceiptsCents:row.unappliedReceiptsCents,arOpeningCents:row.arOpeningCents},lines:p.lines.filter((l:V)=>l.customerId===customerId),movementCents:balances.arMovementCents,closingArCents:s(n(row.arOpeningCents)+n(balances.arMovementCents)),closingUnappliedReceiptsCents:s(n(row.unappliedReceiptsCents)+n(balances.unappliedReceiptsCents))};}
