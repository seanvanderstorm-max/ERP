import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {uuid} from '../production/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {billingProof} from '../billing/packet.js';
import {cashShadowJournals} from '../cash-shadow/packet.js';
import {arJournals} from '../statements/packet.js';
import {openingOverlap} from './overlap.js';
import {supplierFigures,supplierOverlap,apJournals} from './supplier.js';
export const kinds=['opening_balance','supplier_opening'];
export const lineKinds=['invoice_open','unapplied_credit','unapplied_receipt'];
/** Per-kind party key, line kinds and the one line kind that may carry a due date. */
export const spec:Record<string,{party:string;lineKinds:string[];due:string;purpose:string}>={opening_balance:{party:'customerId',lineKinds,due:'invoice_open',purpose:'synthetic_opening_balance_declaration'},supplier_opening:{party:'vendorId',lineKinds:['bill_open','vendor_credit','vendor_prepayment'],due:'bill_open',purpose:'synthetic_supplier_opening_declaration'}};
export const engine='opening-balance-v1';
const bad=(m:string):never=>fail('INVALID_OPENING',400,m);
const isoDay=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const text=(v:unknown,max:number,required:boolean)=>{if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\ufeff]/.test(v)||(required&&!v.trim()))bad('Invalid or missing opening text');return (v as string).trim();};
export function exactOpening(v:V,keys:string[],required=keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k))||required.some(k=>!Object.hasOwn(v,k)))bad('Invalid or missing opening fields');}
const n=(v:unknown)=>BigInt(String(v??'0'));
const s=(v:bigint)=>v.toString();
/** Strict normalization. Lines are sorted by customer, kind and reference so equal declarations always hash equally. */
export function normalizeOpening(kind:string,d:V){exactOpening(d,['title','asOf','controlCents','notes','lines','documents']);
 if(!kinds.includes(kind)||!Array.isArray(d.documents)||!d.documents.length||d.documents.length>30)bad('Supported kind and bounded private evidence required');
 if(!isoDay(d.asOf)||d.asOf>new Date().toISOString().slice(0,10)||d.asOf<'2000-01-01')fail('OPENING_ASOF',422,'Explicit as-of date from 2000-01-01 up to today (UTC) required');
 if(typeof d.controlCents!=='string'||!/^-?(?:0|[1-9]\d{0,14})$/.test(d.controlCents)||d.controlCents==='-0')bad('Declared control must be exact signed cents as a decimal string');
 if(!Array.isArray(d.lines)||!d.lines.length||d.lines.length>500)bad('One to 500 declared lines required');
 const documents=d.documents.map((p:V)=>{exactOpening(p,['jobId','documentId','versionId']);return {jobId:uuid(p.jobId),documentId:uuid(p.documentId),versionId:uuid(p.versionId)};});if(new Set(documents.map((p:V)=>p.versionId)).size!==documents.length)bad('Duplicate evidence');
 const sp=spec[kind]!,pk=sp.party;
 const seen=new Set<string>(),lines=d.lines.map((l:V)=>{exactOpening(l,[pk,'kind','cents','reference','dueDate'],[pk,'kind','cents','reference']);if(!sp.lineKinds.includes(l.kind))bad('Supported line kind required');if(typeof l.cents!=='string'||!/^[1-9]\d{0,14}$/.test(l.cents))bad('Line cents must be a positive exact decimal string');const reference=text(l.reference,120,true);if(l.dueDate!==undefined&&(l.kind!==sp.due||!isoDay(l.dueDate)))bad('Due date is only for open invoices or bills and must be a valid date');const partyId=uuid(l[pk]),key=[partyId,l.kind,reference.normalize('NFKC').replace(/\s+/g,'').toLowerCase()].join('|');if(seen.has(key))bad('Duplicate party, kind and reference');seen.add(key);return {[pk]:partyId,kind:l.kind as string,cents:l.cents as string,reference,...(l.dueDate?{dueDate:l.dueDate as string}:{})};}).sort((a:V,b:V)=>a[pk]<b[pk]?-1:a[pk]>b[pk]?1:a.kind<b.kind?-1:a.kind>b.kind?1:a.reference.toLowerCase()<b.reference.toLowerCase()?-1:1);
 return {title:text(d.title,200,true),asOf:d.asOf as string,controlCents:d.controlCents as string,notes:text(d.notes,4000,false),lines,documents};}
export async function openingRetained(c:PoolClient,r:V){const v=(await c.query('SELECT * FROM roof_ops.opening_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];if(!v||v.snapshot_sha256!==proposalHash(r)||stableJSON(v.snapshot)!==stableJSON(r))fail('OPENING_INTEGRITY',503,'Opening record root differs from immutable history');let effective=null;if(r.effectiveRevision){const e=(await c.query('SELECT * FROM roof_ops.opening_version WHERE record_id=$1 AND number=$2',[r.id,r.effectiveRevision])).rows[0];if(!e||e.action!=='accept'||e.snapshot.state!=='accepted'||proposalHash(e.snapshot)!==e.snapshot_sha256)fail('OPENING_INTEGRITY',503,'Independent accepted history missing');effective={id:r.id,versionId:e.id,sha256:e.snapshot_sha256,snapshot:e.snapshot};}return {id:r.id,root:r,effective};}
/** Pure: per-customer figures, entity totals and the control tie from the declared lines alone. AR opening = invoices open minus unapplied credits; unapplied receipts stay separate. */
export function openingFigures(lines:V[],controlCents:string,names:Map<string,{name:string;revision:number}>){const by=new Map<string,{inv:bigint;cr:bigint;rc:bigint;count:number}>();for(const l of lines){const x=by.get(l.customerId)??{inv:0n,cr:0n,rc:0n,count:0};const v=n(l.cents);if(l.kind==='invoice_open')x.inv+=v;else if(l.kind==='unapplied_credit')x.cr+=v;else x.rc+=v;x.count++;by.set(l.customerId,x);}
 const customers=[...by.entries()].sort((a,b)=>a[0]<b[0]?-1:1).map(([id,x])=>({customerId:id,name:names.get(id)?.name??null,revision:names.get(id)?.revision??null,lineCount:x.count,invoicesOpenCents:s(x.inv),unappliedCreditsCents:s(x.cr),unappliedReceiptsCents:s(x.rc),arOpeningCents:s(x.inv-x.cr)}));
 const t=customers.reduce((a,c)=>({inv:a.inv+n(c.invoicesOpenCents),cr:a.cr+n(c.unappliedCreditsCents),rc:a.rc+n(c.unappliedReceiptsCents),ar:a.ar+n(c.arOpeningCents)}),{inv:0n,cr:0n,rc:0n,ar:0n}),diff=t.ar-n(controlCents);
 return {customers,totals:{invoicesOpenCents:s(t.inv),unappliedCreditsCents:s(t.cr),unappliedReceiptsCents:s(t.rc),arOpeningCents:s(t.ar)},control:{declaredCents:controlCents,arOpeningCents:s(t.ar),differenceCents:s(diff),matched:diff===0n}};}
export {openingOverlap};
export async function openingPacket(c:PoolClient,ctx:RequestContext,kind:string,data:V,clean=false):Promise<V>{const documents=[];for(const d of data.documents)documents.push(await billingProof(c,ctx,d,clean));
 if(kind==='supplier_opening'){const ids=[...new Set<string>(data.lines.map((l:V)=>l.vendorId))],rows=(await c.query("SELECT id,data->>'name' AS name,revision,branch_id FROM roof_ops.purchase_record WHERE kind='vendor' AND state='active' AND id=ANY($1::uuid[]) ORDER BY id FOR SHARE",[ids])).rows;if(rows.length!==ids.length||rows.some((r:V)=>!ctx.branchIds.includes(r.branch_id)))fail('OPENING_VENDOR',422,'Every declared line needs a current active vendor in an authorized branch');
  const names=new Map<string,{name:string;revision:number}>(rows.map((r:V)=>[r.id,{name:r.name,revision:r.revision}])),figures=supplierFigures(data.lines,data.controlCents,names),overlap=supplierOverlap(new Set(ids),data.asOf,await apJournals(c));
  const basis={engine,kind,entityId:ctx.entityId,currency:'USD',purpose:spec[kind]!.purpose,bookAuthority:'quickbooks',externalRelease:false,productionBalance:false,declaredOnly:true,verified:false,postedToLedger:false,externallyReconciled:false,statementsUseOpenings:false,delivered:false,asOf:data.asOf,documents,lines:data.lines,...figures,overlap};return {...basis,basisSha256:proposalHash(basis)};}
 const ids=[...new Set<string>(data.lines.map((l:V)=>l.customerId))],rows=(await c.query('SELECT id,display_name,revision FROM roof_ops.customer WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL ORDER BY id FOR SHARE',[ids])).rows;if(rows.length!==ids.length)fail('OPENING_CUSTOMER',422,'Every declared line needs a current enabled customer');
 const names=new Map<string,{name:string;revision:number}>(rows.map((r:V)=>[r.id,{name:r.display_name,revision:r.revision}])),figures=openingFigures(data.lines,data.controlCents,names),ar=await arJournals(c),cash=await cashShadowJournals(c),overlap=openingOverlap(new Set(ids),data.asOf,ar,cash);
 const basis={engine,kind,entityId:ctx.entityId,currency:'USD',purpose:'synthetic_opening_balance_declaration',bookAuthority:'quickbooks',externalRelease:false,productionBalance:false,declaredOnly:true,verified:false,postedToLedger:false,externallyReconciled:false,statementsUseOpenings:true,delivered:false,asOf:data.asOf,documents,lines:data.lines,...figures,overlap};return {...basis,basisSha256:proposalHash(basis)};}
/** Acceptance gates: an opening that does not tie to its own control, or that overlaps retained shadow activity, is not accepted. */
export function assertOpeningAcceptable(p:V){if(!p.control.matched)fail('OPENING_CONTROL_DIFFERENCE',422,'Declared openings do not tie to the declared QuickBooks control total; correct the declaration');if(p.overlap.length)fail('OPENING_OVERLAP',422,'Shadow ledger activity exists on or before the as-of date for a declared customer or vendor; choose an earlier as-of date or exclude them');}
export function assertOpeningReview(data:V,fresh:V){if(fresh.asOf!==data.asOf||fresh.control.declaredCents!==data.controlCents)fail('OPENING_INTEGRITY',503,'Opening basis identity mismatch');}
