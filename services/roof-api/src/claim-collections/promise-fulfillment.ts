import type {PoolClient} from 'pg';
import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {applicationCapacity,applicationCounterparts,applicationPin} from './collection-application-capacity.js';
import {applicationFacts,externalCandidate,externalPage} from './collection-external-applications.js';
import {nativeApplicationRows} from './collection-native-applications.js';
import {journalStamp} from './collection-job-journal.js';
import {fileConflict} from './depreciation-errors.js';
import {payeeKey} from './mortgage-endorsements.js';

export const isPromiseMatch=(a:string)=>a==='match_promise_receipt'||a==='void_promise_match';
export function fulfillmentView(p:V,items:V[]=p.fulfillment?.items??[]){
  const matched=items.reduce((sum,m)=>m.status==='recorded'?sum+BigInt(m.amountCents):sum,0n);
  return {items,matchedCents:String(matched),remainingCents:p.status==='voided'?'0':String(BigInt(p.current.promisedCents)-matched)};
}
export function withFulfillment(p:V,items:V[]){
  const fulfillment=fulfillmentView(p,items);return {...p,fulfillment,status:p.status==='voided'?p.status:fulfillment.remainingCents==='0'?'fulfilled':'active'};
}
export function eligibleApplication(p:V,a:V,asOf:string){
  const v=p.invoice,source=a.source;
  if(a.payerRole!==p.payer.payerRole||payeeKey(a.payerName)!==payeeKey(p.payer.payerName)||a.applicationDate<p.original.promiseDate||a.applicationDate>asOf||
    a.invoiceCents!==v.invoiceCents||a.invoiceDate!==v.invoiceDate)return false;
  if(v.source.kind==='roofus'&&source.kind==='roofus')return v.source.invoiceId===source.invoiceId&&v.source.invoiceVersionId===source.invoiceVersionId;
  if(payeeKey(v.invoiceReference)!==payeeKey(a.invoiceReference))return false;
  return v.source.kind!=='external'||source.kind!=='external'||payeeKey(v.sourceSystem)!==payeeKey(a.sourceSystem)||payeeKey(v.accountReference)===payeeKey(a.accountReference);
}
export function matchInput(p:V):V{
  const common=['action','expectedRevision','expectedSha256','sourceReference'],base={action:p.action,...headPin(p),sourceReference:wording(p.sourceReference,200,'the match or correction source')};
  if(p.action==='void_promise_match'){
    exact(p,[...common,'matchId','matchSha256','reason']);if(!sha(p.matchSha256))return bad('Choose the exact active promise application match.');
    return {...base,matchId:id(p.matchId),matchSha256:p.matchSha256,reason:wording(p.reason,500,'the reason for correcting this match')};
  }
  exact(p,[...common,'termsSha256','source','amountCents']);
  if(!sha(p.termsSha256)||typeof p.amountCents!=='string'||!/^[1-9]\d{0,14}$/.test(p.amountCents))return bad('Choose the current promise terms and enter positive whole cents.');
  return {...base,termsSha256:p.termsSha256,source:applicationPin(p.source),amountCents:p.amountCents};
}
export function promiseMatchFacts(cmd:V,p:V,eventId:string,at:string,application?:V):V{
  const view=fulfillmentView(p);
  if(cmd.action==='void_promise_match'){
    const active=view.items.find(m=>m.matchId===cmd.matchId&&m.event.sha256===cmd.matchSha256&&m.status==='recorded');
    if(!active||p.status==='voided')return fileConflict('Choose the active match on this promise.');
    return {matchId:cmd.matchId,matchSha256:cmd.matchSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  if(p.status!=='active'||p.current.event.sha256!==cmd.termsSha256||!application||!eligibleApplication(p,application,calendarDay(at,checklistZone)))return fileConflict('Select the current promise and an applied receipt for its invoice and payer on or after the original promise.');
  if(BigInt(cmd.amountCents)>BigInt(view.remainingCents)||BigInt(cmd.amountCents)>BigInt(application.appliedCents))return fileConflict('The match exceeds the unpaid promise or applied source amount.');
  return {matchId:eventId,promiseId:p.promiseId,terms:p.current.event,source:application.source,application:applicationFacts(application),amountCents:cmd.amountCents,sourceReference:cmd.sourceReference};
}
export function retainedPromiseMatch(e:V){
  const d=e.data,fields=e.action==='match_promise_receipt'?{termsSha256:d.terms.sha256,source:d.source,amountCents:d.amountCents,sourceReference:d.sourceReference}:d;
  return matchInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectPromiseMatch(p:V,e:V):V{
  const prior:V[]=p.fulfillment?.items??[],d=e.data,stamp=journalStamp(e);
  const items=e.action==='match_promise_receipt'?[...prior,{...d,...stamp,status:'recorded',voided:null}]:prior.map(m=>m.matchId!==d.matchId?m:
    {...m,status:'voided',voided:{...stamp,reason:d.reason,sourceReference:d.sourceReference}});
  return withFulfillment({...p,revision:e.revision,sha256:e.sha256},items);
}
type Cursor={applicationId:string;invoiceId:string};
function decodeCursor(v:unknown,kind:string,idValue:string):Cursor|null{
  if(v===undefined)return null;
  if(typeof v!=='string'||v.length>260||!/^[a-zA-Z0-9_-]+$/.test(v))return bad('Use a valid promise application cursor.');
  const parts=Buffer.from(v,'base64url').toString('utf8').split('|');
  if(parts.length!==4||parts[0]!==kind||parts[1]!==idValue||kind==='external'&&parts[2]!==parts[3])return bad('Use a cursor from this promise and source register.');
  return {applicationId:id(parts[2]),invoiceId:id(parts[3])};
}
const cursorOf=(s:V):Cursor=>({applicationId:s.applicationId??s.sourceId,invoiceId:s.invoiceId??s.sourceId});
export async function promiseCandidates(c:PoolClient,job:V,p:V,kind:string,after:unknown,limit:number){
  if(!['roofus','external'].includes(kind))return bad('Choose the RoofUs or external source register.');
  let position=decodeCursor(after,kind,p.promiseId);const matching:V[]=[],batch=Math.max(25,limit+1),role=p.payer.payerRole,asOf=calendarDay(new Date().toISOString(),checklistZone);
  while(matching.length<=limit){
    const rows=kind==='roofus'?await nativeApplicationRows(c,job,position,batch,role):(await externalPage(c,job.id,position?.applicationId??null,batch,role)).map(externalCandidate);
    matching.push(...rows.filter(a=>eligibleApplication(p,a,asOf)));if(rows.length<batch)break;position=cursorOf(rows[rows.length-1]!.source);
  }
  const page=matching.slice(0,limit),mirrors=await applicationCounterparts(c,job,kind,page),items:V[]=[];
  for(const a of page){
    const cap=await applicationCapacity(c,job,a,p.promiseId,mirrors);
    items.push({...a,matchedCents:cap.matchedCents,availableCents:cap.sameTarget?'0':cap.availableCents,
      ...(cap.ambiguous?{availabilityIssue:'Conflicting accounting source identities.'}:cap.sameTarget?{availabilityIssue:'This application already has an active match on the promise.'}:{})});
  }
  const last=items.at(-1),cursor=last?cursorOf(last.source):null;
  return {items,nextCursor:matching.length>limit&&cursor?Buffer.from([kind,p.promiseId,cursor.applicationId,cursor.invoiceId].join('|')).toString('base64url'):null};
}
