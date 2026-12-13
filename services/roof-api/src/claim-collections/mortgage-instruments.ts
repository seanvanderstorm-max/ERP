import {bad,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {heldCheckPin} from './mortgage-check-pin.js';
import {checklistZone} from './mortgage-checklist.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {sourceDay} from './mortgage-endorsements.js';
import {caseConflict,caseCorrupt} from './mortgage-errors.js';

export const isInstrumentAction=(action:string)=>['record_check_stop','link_replacement_check','void_check_stop','void_replacement_link'].includes(action);
export function instrumentInput(p:V):V{
  const base=['action','expectedRevision','expectedSha256'],common={action:p.action,...headPin(p)};
  switch(p.action){
    case 'record_check_stop':
      exact(p,[...base,'checkRevision','checkSha256','stopDate','reason','evidence']);
      if(!positive(p.checkRevision)||!sha(p.checkSha256))return bad('Select the exact held check to stop.');
      return {...common,checkRevision:p.checkRevision,checkSha256:p.checkSha256,stopDate:sourceDay(p.stopDate),reason:wording(p.reason,500,'the stated reason for the stop'),evidence:collectionEvidence(p.evidence)};
    case 'link_replacement_check':
      exact(p,[...base,'stopSha256','replacementCheckId','replacementRevision','replacementSha256','sourceReference']);
      if(!sha(p.stopSha256)||!positive(p.replacementRevision)||!sha(p.replacementSha256))return bad('Select the active stop and an independently registered replacement check.');
      return {...common,stopSha256:p.stopSha256,replacementCheckId:id(p.replacementCheckId),replacementRevision:p.replacementRevision,
        replacementSha256:p.replacementSha256,sourceReference:wording(p.sourceReference,200,'the document identifying the replacement check')};
    case 'void_replacement_link':
      exact(p,[...base,'linkSha256','reason','sourceReference']);if(!sha(p.linkSha256))return bad('Select the replacement link to correct.');
      return {...common,linkSha256:p.linkSha256,reason:wording(p.reason,500,'the reason for correcting the replacement'),sourceReference:wording(p.sourceReference,200,'the correction source')};
    default:
      exact(p,[...base,'stopSha256','reason','evidence']);if(!sha(p.stopSha256))return bad('Select the exact erroneous stop.');
      return {...common,stopSha256:p.stopSha256,reason:wording(p.reason,500,'the reason for voiding the stop observation'),evidence:collectionEvidence(p.evidence)};
  }
}
export function activeInstruments(record:V|null){
  const stop:V|null=record?.instrumentHistory?.stops.find((s:V)=>s.status==='recorded')??null;
  const replacement:V|null=record?.instrumentHistory?.replacements.find((s:V)=>s.status==='recorded')??null;
  return {stop,replacement};
}
export function instrumentFacts(cmd:V,record:V|null,_eventId:string,createdAt:string,source?:V):V{
  if(!record)return caseConflict('Open the mortgage collection case before recording an instrument stop or replacement.');
  const {stop,replacement}=activeInstruments(record);
  if(cmd.action==='record_check_stop'){
    if(stop)return caseConflict('This instrument already has a recorded stop.');
    if(!source||source.checkId!==record.caseId||source.sha256!==cmd.checkSha256||source.revision!==cmd.checkRevision)return caseConflict('Review the current held-check source before recording its stop.');
    if(cmd.stopDate<source.checkDate||cmd.stopDate>calendarDay(createdAt,checklistZone))return bad('Enter the effective stop date from the original issue date through today.');
    return {instrument:heldCheckPin(source),stopDate:cmd.stopDate,reason:cmd.reason,evidence:cmd.evidence};
  }
  if(cmd.action==='void_replacement_link'){
    if(!replacement||replacement.event.sha256!==cmd.linkSha256)return caseConflict('Select the current replacement link.');
    return {linkSha256:cmd.linkSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  if(!stop||stop.event.sha256!==cmd.stopSha256||replacement)return caseConflict('Select an active stop without an existing replacement link.');
  if(cmd.action==='void_check_stop')return {stopSha256:cmd.stopSha256,reason:cmd.reason,evidence:cmd.evidence};
  if(!source||source.checkId===record.caseId||source.claimId!==record.claimId||source.jobId!==record.jobId||source.branchId!==record.branchId||
    source.checkId!==cmd.replacementCheckId||source.revision!==cmd.replacementRevision||source.sha256!==cmd.replacementSha256)
    return caseConflict('Select a different independently registered check from this claim at its reviewed revision.');
  return {stop:stop.event,instrument:heldCheckPin(source),sourceReference:cmd.sourceReference};
}
export function retainedInstrumentCommand(e:V){
  const d=e.data,facts=e.action==='record_check_stop'?{checkRevision:d.instrument.revision,checkSha256:d.instrument.sha256,stopDate:d.stopDate,reason:d.reason,evidence:d.evidence}:
    e.action==='link_replacement_check'?{stopSha256:d.stop.sha256,replacementCheckId:d.instrument.checkId,replacementRevision:d.instrument.revision,
      replacementSha256:d.instrument.sha256,sourceReference:d.sourceReference}:d;
  return instrumentInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...facts});
}
export function projectInstrument(record:V,e:V){
  const prior=record.instrumentHistory??{stops:[],replacements:[]},d=e.data,stamp={event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  const updatingStop=e.action==='record_check_stop'||e.action==='void_check_stop',key=updatingStop?'stops':'replacements',rows:V[]=prior[key];
  if(!e.action.startsWith('void_'))return {...record,instrumentHistory:{...prior,[key]:[...rows,{...d,...stamp,status:'recorded',voided:null}]}};
  const target=updatingStop?d.stopSha256:d.linkSha256,voided={reason:d.reason,...(updatingStop?{evidence:d.evidence}:{sourceReference:d.sourceReference}),...stamp};
  return {...record,instrumentHistory:{...prior,[key]:rows.map(v=>v.event.sha256===target?{...v,status:'voided',voided}:v)}};
}
export function instrumentView(record:V|null,check:V){
  const {stop,replacement}=activeInstruments(record),gross=BigInt(check.remainingCents),face=BigInt(replacement?.instrument.faceCents??'0');
  const superseded=face<gross?face:gross;
  return {status:replacement?'reissued':stop?'stopped':'active',stop,replacement,availableCents:stop?'0':String(gross),disputedCents:stop?String(gross-superseded):'0',supersededCents:String(superseded)};
}
export function checkReplacementGraph(records:V[],proposed?:{from:string,to:string}){
  const edges=new Map<string,string>(),targets=new Set<string>();
  const add=(from:string,to:string)=>{
    if(from===to||edges.has(from)||targets.has(to))return false;
    edges.set(from,to);targets.add(to);return true;
  };
  for(const r of records){const link=activeInstruments(r).replacement;if(link&&!add(r.caseId,link.instrument.checkId))return caseCorrupt();}
  if(proposed&&!add(proposed.from,proposed.to))return caseConflict('This check is already linked as a replacement.');
  const finished=new Set<string>();
  for(const node of edges.keys()){
    const path=new Set<string>();let at:string|undefined=node;
    while(at!==undefined&&!finished.has(at)){
      if(path.has(at))return proposed?caseConflict('An instrument cannot replace one of its predecessors.'):caseCorrupt();
      path.add(at);at=edges.get(at);
    }
    for(const seen of path)finished.add(seen);
  }
}
