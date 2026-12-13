import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,headPin,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {heldCheckAt} from './held-checks.js';
import {heldReturnHistory,heldReturnTable} from './held-check-returns.js';
import {mortgageWorkflow} from './mortgage-actions.js';
import {checklistView} from './mortgage-checklist.js';
import {caseConflict,caseCorrupt} from './mortgage-errors.js';
import {heldCheckPin} from './mortgage-check-pin.js';
import {checkReplacementGraph,instrumentView} from './mortgage-instruments.js';

export const caseTable='roof_ops.mortgage_case_event';
export {heldCheckPin};
export function mortgageInput(p:V):V{
  const workflow=mortgageWorkflow(p?.action);if(workflow)return workflow.input(p);
  const keys=['action','expectedRevision','expectedSha256','checkRevision','checkSha256','payerName','payerSourceReference'];exact(p,[...keys,'purpose'],keys);
  if(p.purpose!==undefined&&p.purpose!=='reconcile_prior_release')return bad('Choose the purpose of this reconciliation case.');
  if(p.action!=='open'||!positive(p.checkRevision)||!sha(p.checkSha256))return bad('Choose the exact held check and its current revision.');
  return {action:'open',...headPin(p),checkRevision:p.checkRevision,checkSha256:p.checkSha256,payerName:wording(p.payerName,200,'the payer named on the check'),
    payerSourceReference:wording(p.payerSourceReference,200,'the source naming the payer'),...(p.purpose?{purpose:p.purpose}:{})};
}
export function openFacts(cmd:V,current:V,existing:V|null){
  if(existing||cmd.expectedRevision!==0||cmd.expectedSha256!==null)return caseConflict('A mortgage collection case already exists for this check. Refresh the case.');
  if(cmd.checkRevision!==current.revision||cmd.checkSha256!==current.sha256)return caseConflict('The held check changed. Review its current observed balance.');
  const retrospective=cmd.purpose==='reconcile_prior_release';
  if(!['mortgage_held','joint_check'].includes(current.kind))return caseConflict('Choose an eligible held check.');
  if(retrospective&&(current.remainingCents!=='0'||BigInt(current.releasedCents)<=0n))return caseConflict('Prior-release reconciliation is available after the entire check was released.');
  if(!retrospective&&BigInt(current.remainingCents)<=0n)return caseConflict('Choose a check with a positive amount still held.');
  return {payerName:cmd.payerName,payerSourceReference:cmd.payerSourceReference,heldCheck:heldCheckPin(current),...(retrospective?{purpose:cmd.purpose}:{})};
}
function openCase(e:V){
  return {caseId:e.caseId,claimId:e.claimId,jobId:e.jobId,branchId:e.branchId,payerName:e.data.payerName,payerSourceReference:e.data.payerSourceReference,
    heldCheck:e.data.heldCheck,openedAt:e.createdAt,openedBy:e.actor,...(e.data.purpose?{purpose:e.data.purpose}:{})};
}
export async function mortgageHistory(c:PoolClient,claim:string,caseId:string,cutoff?:string){
  const where=cutoff?" AND ((event->>'createdAt')::timestamptz AT TIME ZONE 'America/Chicago')::date<=$3::date":'';
  const rows=(await c.query('SELECT * FROM '+caseTable+' WHERE claim_id=$1 AND case_id=$2'+where+' ORDER BY revision',cutoff?[claim,caseId,cutoff]:[claim,caseId])).rows;
  const events:V[]=[],receipts:V[]=[],checkSources=new Map<number,V>();let record:V|null=null;
  for(const row of rows){
    const e=row.event,prior=events.at(-1);
    if(!e||proposalHash(e)!==row.event_sha256||e.id!==row.id||e.claimId!==row.claim_id||e.caseId!==row.case_id||e.branchId!==row.branch_id||
      e.jobId!==row.job_id||e.actor!==row.actor||e.action!==row.action||e.financialEffect!=='none'||e.revision!==row.revision||e.revision!==(prior?.revision??0)+1||
      e.previousSha256!==row.previous_sha256||e.previousSha256!==(prior?.sha256??null)||(e.data?.evidence?.versionId??null)!==row.document_version_id)return caseCorrupt();
    const cached=checkSources.get(row.check_revision),source=cached??await heldCheckAt(c,claim,caseId,row.check_revision);
    if(!cached)checkSources.set(row.check_revision,source);
    if(source.sha256!==row.check_sha256||source.jobId!==e.jobId||source.branchId!==e.branchId)return caseCorrupt();
    const workflow=mortgageWorkflow(e.action);
    if((e.data?.release?.revision??null)!==row.matched_release_revision||(e.data?.release?.sha256??null)!==row.matched_release_sha256)return caseCorrupt();
    let related:V|undefined;
    if(e.action==='match_draw_release'){
      related=checkSources.get(row.matched_release_revision)??await heldCheckAt(c,claim,caseId,row.matched_release_revision);
      checkSources.set(row.matched_release_revision,related);
    }
    const stopPin=e.action==='record_check_stop'?e.data.instrument:null,replacement=e.action==='link_replacement_check'?e.data.instrument:null;
    if((stopPin?.revision??null)!==row.stop_check_revision||(stopPin?.sha256??null)!==row.stop_check_sha256||
      (replacement?.checkId??null)!==row.replacement_check_id||(replacement?.revision??null)!==row.replacement_revision||(replacement?.sha256??null)!==row.replacement_sha256)return caseCorrupt();
    if(stopPin){
      related=checkSources.get(stopPin.revision)??await heldCheckAt(c,claim,caseId,stopPin.revision);
      checkSources.set(stopPin.revision,related);
    }
    if(replacement)related=await heldCheckAt(c,claim,replacement.checkId,replacement.revision);
    try{
      if(workflow&&record?.heldCheck.sha256!==source.sha256)return caseCorrupt();
      const cmd=workflow?workflow.retained(e):mortgageInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,checkRevision:row.check_revision,
        checkSha256:row.check_sha256,payerName:e.data.payerName,payerSourceReference:e.data.payerSourceReference,...(e.data.purpose?{purpose:e.data.purpose}:{})});
      const data=workflow?workflow.facts(cmd,record,e.id,e.createdAt,related):openFacts(cmd,source,record);
      if(proposalHash(data)!==proposalHash(e.data)||proposalHash({claimId:claim,caseId,...cmd})!==row.request_sha256)return caseCorrupt();
    }catch{return caseCorrupt();}
    if(e.data.evidence?.kind==='job_document')await verifyPrivateEvidence(c,e.jobId,e.data.evidence,false);
    const entry={...e,sha256:row.event_sha256};events.push(entry);record=workflow?workflow.project(record!,entry):openCase(entry);
    receipts.push({event:entry,requestKey:row.request_key,requestSha256:row.request_sha256});
  }
  const clock=cutoff?cutoff+'T12:00:00Z':(await c.query('SELECT transaction_timestamp() AS at')).rows[0].at.toISOString() as string;
  const documentChecklist=checklistView(record,clock);if(record&&documentChecklist.items.length)record={...record,documentChecklist};
  return {record,events,receipts,documentChecklist};
}
export async function mortgageRecords(c:PoolClient,claim:string,after:string|null,limit:number){
  const rows=(await c.query('SELECT case_id FROM '+caseTable+' WHERE claim_id=$1 AND revision=1 AND ($2::uuid IS NULL OR case_id>$2) ORDER BY case_id LIMIT $3',[claim,after,limit])).rows;
  const items:V[]=[];for(const r of rows){const {record}=await mortgageHistory(c,claim,r.case_id);if(!record)return caseCorrupt();items.push(record);}return items;
}
export async function mortgagePreservation(c:PoolClient,ctx:RequestContext,claim?:string){
  const rows=(await c.query('SELECT claim_id,case_id FROM '+caseTable+' WHERE revision=1 AND branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR claim_id=$2) ORDER BY claim_id,case_id',
    [ctx.branchIds,claim??null])).rows;
  const receipts:V[]=[];for(const r of rows)receipts.push(...(await mortgageHistory(c,r.claim_id,r.case_id)).receipts);return receipts;
}
type InstrumentStatus=ReturnType<typeof instrumentView>&{returnedCheck?:V;returnedHeldCents?:string};
export function withBankReturn(instrument:ReturnType<typeof instrumentView>,active:V|null):InstrumentStatus{
  if(!active)return instrument;
  return {...instrument,status:'returned',returnedCheck:active,returnedHeldCents:instrument.availableCents,availableCents:'0'};
}
export async function instrumentStatusMap(c:PoolClient,claim:string,checks:V[]):Promise<Record<string,InstrumentStatus>>{
  if(!checks.length)return {};
  const rows=(await c.query('SELECT DISTINCT case_id FROM '+caseTable+" WHERE claim_id=$1 AND case_id=ANY($2::uuid[]) AND action='record_check_stop'",[claim,checks.map(v=>v.checkId)])).rows;
  const byId=new Map(checks.map(v=>[v.checkId,v])),statuses:Record<string,InstrumentStatus>={};
  for(const r of rows){const {record}=await mortgageHistory(c,claim,r.case_id);statuses[r.case_id]=instrumentView(record,byId.get(r.case_id)!);}
  const returns=(await c.query('SELECT check_id FROM '+heldReturnTable+' WHERE claim_id=$1 AND check_id=ANY($2::uuid[]) AND revision=1',[claim,[...byId.keys()]])).rows;
  for(const {check_id} of returns){
    const {active}=await heldReturnHistory(c,claim,check_id);
    if(active)statuses[check_id]=withBankReturn(statuses[check_id]??instrumentView(null,byId.get(check_id)!),active);
  }
  return statuses;
}
export async function assertReplacementLink(c:PoolClient,claim:string,from:string,to:string){
  const rows=(await c.query('SELECT DISTINCT case_id FROM '+caseTable+" WHERE claim_id=$1 AND action='link_replacement_check' ORDER BY case_id",[claim])).rows;
  const records:V[]=[];for(const r of rows){const {record}=await mortgageHistory(c,claim,r.case_id);if(!record)return caseCorrupt();records.push(record);}
  checkReplacementGraph(records,{from,to});
}
export async function mortgageHandoff(c:PoolClient,claim:string){
  const rows=(await c.query('SELECT case_id FROM '+caseTable+' WHERE claim_id=$1 AND revision=1 ORDER BY case_id',[claim])).rows;
  const items=[];for(const {case_id:caseId} of rows){
    const {record,events}=await mortgageHistory(c,claim,caseId);if(!record)return caseCorrupt();
    const currentCheck=heldCheckPin(await heldCheckAt(c,claim,caseId));
    const {active}=await heldReturnHistory(c,claim,caseId);
    items.push({case:record,currentCheck,events,...(record.instrumentHistory||active?{instrumentStatus:withBankReturn(instrumentView(record,currentCheck),active)}:{})});
  }checkReplacementGraph(items.map(v=>v.case));return items;
}
