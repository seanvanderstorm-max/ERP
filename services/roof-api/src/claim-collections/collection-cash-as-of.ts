import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {reservationTable} from './collection-application-capacity.js';
import {externalCandidate,externalHistory,externalTable,externalTransition} from './collection-external-applications.js';
import {journalPin} from './collection-job-journal.js';
import {nativeApplication} from './collection-native-applications.js';
import {promiseHistory} from './collection-promises.js';
import {depreciationHistory} from './depreciation-file.js';
import {fileCorrupt} from './depreciation-errors.js';
import {checklistZone} from './mortgage-checklist.js';
import {payeeKey} from './mortgage-endorsements.js';

type Exception={reason:string;sourceReferences:string[]};
const lineKey=(a:V)=>JSON.stringify([payeeKey(a.invoiceReference),payeeKey(a.applicationReference)]);
const through=(timestamp:string,cutoff:string)=>calendarDay(timestamp,checklistZone)<=cutoff;

/** Link receipts using either bank trace or receipt reference, including transitive aliases. */
export function receiptRollup(candidates:V[],exceptions:Exception[]=[]) {
  const parents=candidates.map((_,i)=>i),aliases=new Map<string,number>();
  function root(i:number):number{
    while(parents[i]!==i){parents[i]=parents[parents[i]!]!;i=parents[i]!;}
    return i;
  }
  for(const [i,a] of candidates.entries())for(const field of ['receiptTrace','receiptReference']){
    const key=field+'|'+payeeKey(a[field]),other=aliases.get(key);
    if(other===undefined)aliases.set(key,i);else parents[root(i)]=root(other);
  }
  const groups=new Map<number,V[]>(),lineOwners=new Map<string,Set<number>>();
  for(const [i,a] of candidates.entries()){
    const owner=root(i),group=groups.get(owner)??[],owners=lineOwners.get(lineKey(a))??new Set<number>();
    group.push(a);groups.set(owner,group);owners.add(owner);lineOwners.set(lineKey(a),owners);
  }
  const receipts:V[]=[];
  let recorded=0n,native=0n,externalPortions=0n,nativePortions=0n;
  for(const group of groups.values()){
    const a=group.find(c=>c.source.kind==='external')??group[0]!;
    const lines=new Map<string,V[]>(),invoiceKinds=new Map<string,Set<string>>(),reasons=new Set<string>();
    const nativeIds=new Set(group.filter(c=>c.source.kind==='roofus').map(c=>c.source.receiptId));
    if(nativeIds.size>1)reasons.add('Separate RoofUs receipts share a receipt reference or bank trace.');
    for(const row of group){
      if(row.receiptCents!==a.receiptCents||row.receiptDate!==a.receiptDate||row.payerRole!==a.payerRole||payeeKey(row.payerName)!==payeeKey(a.payerName))
        reasons.add('The linked receipt references have different payer, amount or date evidence.');
      const identity=lineKey(row),invoice=payeeKey(row.invoiceReference),entries=lines.get(identity)??[],kinds=invoiceKinds.get(invoice)??new Set<string>();
      entries.push(row);lines.set(identity,entries);kinds.add(row.source.kind);invoiceKinds.set(invoice,kinds);
      if(lineOwners.get(identity)!.size>1)reasons.add('An invoice application reference identifies different receipts.');
    }
    let appliedExternal=0n,appliedNative=0n;
    for(const entries of lines.values()){
      const first=entries[0]!,external=entries.some(v=>v.source.kind==='external'),prepared=entries.some(v=>v.source.kind==='roofus');
      if(entries.some(v=>v.appliedCents!==first.appliedCents||v.applicationDate!==first.applicationDate||
        v.invoiceCents!==first.invoiceCents||v.invoiceDate!==first.invoiceDate))
        reasons.add('The same invoice application has different amounts or dates.');
      if(invoiceKinds.get(payeeKey(first.invoiceReference))!.size>1&&!(external&&prepared))
        reasons.add('The two sources assign different application references to the same receipt and invoice.');
      if(external)appliedExternal+=BigInt(first.appliedCents);else appliedNative+=BigInt(first.appliedCents);
    }
    const total=appliedExternal+appliedNative;
    if(total>BigInt(a.receiptCents))reasons.add('The assigned portions exceed the whole instrument.');
    const status=reasons.size?'needs_reconciliation':a.source.kind==='external'?'externally_recorded':'native_preparation';
    const applications=group.map(v=>({source:v.source,sourceSystem:v.sourceSystem,accountReference:v.accountReference,invoiceReference:v.invoiceReference,
      applicationReference:v.applicationReference,applicationDate:v.applicationDate,appliedCents:v.appliedCents,receiptReference:v.receiptReference,
      receiptTrace:v.receiptTrace,receiptDate:v.receiptDate,receiptCents:v.receiptCents,payerName:v.payerName,payerRole:v.payerRole}));
    const refs=[...new Set(applications.map(v=>v.sourceSystem+' / '+v.receiptReference+' / '+v.applicationReference))];
    for(const reason of reasons)exceptions.push({reason,sourceReferences:refs});
    if(!reasons.size){
      if(status==='externally_recorded')recorded+=BigInt(a.receiptCents);else native+=BigInt(a.receiptCents);
      externalPortions+=appliedExternal;nativePortions+=appliedNative;
    }
    receipts.push({status,receiptReference:a.receiptReference,receiptTrace:a.receiptTrace,receiptDate:a.receiptDate,payerName:a.payerName,payerRole:a.payerRole,
      receiptCents:reasons.size?null:a.receiptCents,appliedToJobCents:reasons.size?null:String(total),applications});
  }
  return {receipts,exceptions,recordedReceiptCents:String(recorded),nativePreparationReceiptCents:String(native),
    externallyAppliedToJobCents:String(externalPortions),nativeOnlyAppliedToJobCents:String(nativePortions)};
}

async function externalAt(c:PoolClient,job:V,cutoff:string){
  const rows=(await c.query('SELECT source_id FROM '+externalTable+' WHERE job_id=$1 AND branch_id=$2 AND customer_id=$3 AND revision=1 ORDER BY source_id',
    [job.id,job.branchId,job.customerId])).rows;
  const sources:V[]=[];
  for(const {source_id} of rows){
    const {events}=await externalHistory(c,source_id);let item:V|null=null;
    for(const e of events)if(through(e.createdAt,cutoff))item=externalTransition(e,item);
    if(item?.status==='verified'&&item.record.applicationDate<=cutoff)sources.push(externalCandidate(item));
  }
  return sources;
}

async function nativeAt(c:PoolClient,job:V,cutoff:string,exceptions:Exception[]){
  // Select the last accepted edition known at office midnight first. A later
  // edition can change the invoice allocations on the same application.
  const rows=(await c.query(`WITH editions AS (
    SELECT DISTINCT ON(v.record_id) v.* FROM roof_ops.cash_version v JOIN roof_ops.cash_record r ON
      (r.tenant_id,r.entity_id,r.id)=(v.tenant_id,v.entity_id,v.record_id)
    WHERE r.tenant_id=$1 AND r.entity_id=$2 AND r.kind='application' AND v.action='accept' AND v.snapshot#>>'{data,customerId}'=$3
      AND v.created_at<(($5::date+1)::timestamp AT TIME ZONE 'America/Chicago')
    ORDER BY v.record_id,v.number DESC)
    SELECT v.record_id,v.id AS version,v.snapshot,v.snapshot_sha256,i AS invoice,rv.snapshot#>>'{data,payer,role}' AS payer_role
    FROM editions v CROSS JOIN LATERAL jsonb_array_elements(v.snapshot#>'{packet,invoices}') AS i
    LEFT JOIN roof_ops.cash_version rv ON (rv.tenant_id,rv.entity_id,rv.id)=(v.tenant_id,v.entity_id,(v.snapshot#>>'{packet,funding,versionId}')::uuid)
    WHERE v.snapshot#>>'{data,fundingKind}'='receipt' AND i#>>'{job,id}'=$4 AND i#>>'{job,branchId}'=$6
    ORDER BY v.record_id,i->>'id'`,[job.tenantId,job.entityId,job.customerId,job.id,cutoff,job.branchId])).rows;
  const sources:V[]=[];
  for(const row of rows){
    const s=row.snapshot;if(proposalHash(s)!==row.snapshot_sha256)return fileCorrupt();
    if(s.data.applicationDate>cutoff)continue;
    if(!row.payer_role){
      exceptions.push({reason:'An accepted receipt application lacks an identified payer.',sourceReferences:[s.data.reference,row.invoice.reference]});continue;
    }
    const source={kind:'roofus',applicationId:row.record_id,applicationVersionId:row.version,invoiceId:row.invoice.id,invoiceVersionId:row.invoice.versionId,
      receiptId:s.packet.funding.id,receiptVersionId:s.packet.funding.versionId};
    const candidate=await nativeApplication(c,job,source,false);
    if(candidate.receiptDate<=cutoff&&candidate.invoiceDate<=cutoff)sources.push(candidate);
  }
  return sources;
}

async function matchesAt(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const rows=(await c.query('SELECT DISTINCT p.record_id AS promise_id,d.claim_id FROM '+reservationTable+
    ' r LEFT JOIN roof_ops.collection_promise_event p ON (p.tenant_id,p.entity_id,p.id)=(r.tenant_id,r.entity_id,r.promise_event_id)'+
    ' LEFT JOIN roof_ops.claim_depreciation_event d ON (d.tenant_id,d.entity_id,d.id)=(r.tenant_id,r.entity_id,r.depreciation_event_id)'+
    ' WHERE r.job_id=$1 AND r.customer_id=$2 AND r.action=\'allocate\' AND (p.id IS NOT NULL OR $3) ORDER BY p.record_id,d.claim_id',
    [job.id,job.customerId,now.grants.includes('claims:read')])).rows;
  const matches:V[]=[];
  for(const row of rows){
    const isPromise=!!row.promise_id,history=isPromise?await promiseHistory(c,job,row.promise_id):await depreciationHistory(c,row.claim_id);
    const live=new Map<string,V>();
    for(const e of history.events){
      if(e.jobId!==job.id||e.branchId!==job.branchId)return fileCorrupt();
      if(!through(e.createdAt,cutoff))continue;
      const d=e.data;
      if(e.action==='void_promise_match'||e.action==='void_decision_match'){live.delete(d.matchId);continue;}
      if(e.action!=='match_promise_receipt'&&e.action!=='match_decision_receipt')continue;
      if(d.application.applicationDate>cutoff||d.application.receiptDate>cutoff)continue;
      live.set(e.id,{kind:isPromise?'promise':'depreciation',targetId:isPromise?e.promiseId:d.decisionId,claimId:row.claim_id,
        amountCents:d.amountCents,sourceStatus:d.application.sourceStatus,receiptReference:d.application.receiptReference,
        invoiceReference:d.application.invoiceReference,applicationReference:d.application.applicationReference,source:d.source,event:journalPin(e)});
    }
    matches.push(...live.values());
  }
  return matches;
}

export async function collectionCashAt(c:PoolClient,now:RequestContext,job:V,asOfDate:string){
  for(const grant of ['jobs:read','billing:read','cash:read','claim-collections:read'])requireGrant(now,grant,job.branchId);
  const exceptions:Exception[]=[],external=await externalAt(c,job,asOfDate),native=await nativeAt(c,job,asOfDate,exceptions);
  const matches=await matchesAt(c,now,job,asOfDate),rollup=receiptRollup([...external,...native],exceptions);
  return {...rollup,matches,matchedApplicationCents:String(matches.reduce((s,m)=>s+BigInt(m.amountCents),0n)),
    bankClearanceVerified:false,financialEffect:'none'};
}
