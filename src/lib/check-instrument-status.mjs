import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionEvidence,collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {validActiveReturn} from './held-check-returns.mjs';
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const pin=v=>v&&id(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0&&hash(v.sha256);
const cash=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const audit=v=>v&&text(v.actor)&&Number.isFinite(Date.parse(v.createdAt))&&pin(v.event);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const pinEvent=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
function instrument(c){
  return pin(c)&&id(c.checkId)&&['mortgage_held','joint_check'].includes(c.kind)&&[c.checkReference,c.holder,c.sourceReference].every(text)&&validDueDate(c.checkDate)&&
    [c.faceCents,c.releasedCents,c.remainingCents].every(cash)&&c.faceCents!=='0'&&BigInt(c.faceCents)===BigInt(c.releasedCents)+BigInt(c.remainingCents);
}
const validStop=d=>d&&instrument(d.instrument)&&validDueDate(d.stopDate)&&d.stopDate>=d.instrument.checkDate&&text(d.reason)&&validCollectionEvidence(d.evidence);
const validReplacement=d=>d&&pin(d.stop)&&instrument(d.instrument)&&text(d.sourceReference);
export function validInstrumentChange(e){
  const d=e?.data;if(!d)return false;
  switch(e.action){
    case 'record_check_stop':return validStop(d)&&d.instrument.checkId===e.caseId;
    case 'link_replacement_check':return validReplacement(d)&&d.instrument.checkId!==e.caseId;
    case 'void_check_stop':return hash(d.stopSha256)&&text(d.reason)&&validCollectionEvidence(d.evidence);
    case 'void_replacement_link':return hash(d.linkSha256)&&text(d.reason)&&text(d.sourceReference);
    default:return false;
  }
}
export function validInstrumentStatus(s,check){
  if(!s||!check||!cash(check.remainingCents)||![s.availableCents,s.disputedCents,s.supersededCents].every(cash))return false;
  if(s.status==='returned'){
    const {returnedCheck,returnedHeldCents,...prior}=s;
    if(!validActiveReturn(returnedCheck,check)||!cash(returnedHeldCents)||prior.availableCents!=='0')return false;
    return validInstrumentStatus({...prior,status:prior.replacement?'reissued':prior.stop?'stopped':'active',availableCents:returnedHeldCents},check);
  }
  if(Object.hasOwn(s,'returnedCheck')||Object.hasOwn(s,'returnedHeldCents'))return false;
  const {stop,replacement}=s;
  if(stop===null)return s.status==='active'&&replacement===null&&s.availableCents===check.remainingCents&&s.disputedCents==='0'&&s.supersededCents==='0';
  if(!audit(stop)||stop.status!=='recorded'||stop.voided!==null||!validStop(stop)||stop.instrument.checkId!==check.checkId||stop.instrument.revision>check.revision||s.availableCents!=='0')return false;
  if(replacement===null)return s.status==='stopped'&&s.disputedCents===check.remainingCents&&s.supersededCents==='0';
  if(s.status!=='reissued'||!audit(replacement)||replacement.status!=='recorded'||replacement.voided!==null||!validReplacement(replacement)||
    replacement.instrument.checkId===check.checkId||!same(replacement.stop,stop.event))return false;
  const held=BigInt(check.remainingCents),face=BigInt(replacement.instrument.faceCents),superseded=held<face?held:face;
  return s.supersededCents===String(superseded)&&s.disputedCents===String(held-superseded);
}
export function afterReportedRelease(s,check){
  const gross=BigInt(check.remainingCents),face=BigInt(s?.replacement?.instrument.faceCents??'0'),covered=face<gross?face:gross;
  const current=s?.stop?{...s,availableCents:'0',disputedCents:String(gross-covered),supersededCents:String(covered)}:
    {status:'active',stop:null,replacement:null,availableCents:check.remainingCents,disputedCents:'0',supersededCents:'0'};
  return s?.returnedCheck?{...current,status:'returned',returnedCheck:s.returnedCheck,returnedHeldCents:current.availableCents,availableCents:'0'}:current;
}
export function validHeldInstrumentTotals(group,cases=[],activeReturns=new Map()){
  const fields=['instrumentStatuses','availableCents','disputedCents','supersededCents','returnedHeldCents'];
  const caseStatuses=new Map(cases.filter(item=>item.instrumentStatus).map(item=>[item.case.caseId,item.instrumentStatus]));
  const keys=new Set([...caseStatuses.keys(),...activeReturns.keys()]);
  if(!fields.some(k=>Object.hasOwn(group,k)))return keys.size===0;
  const statuses=group.instrumentStatuses;
  if(!statuses||Array.isArray(statuses)||typeof statuses!=='object'||Object.keys(statuses).length!==keys.size)return false;
  const checks=new Map(group.items.map(item=>[item.checkId,item]));
  let available=0n,disputed=0n,superseded=0n,returned=0n;
  const links=new Map(),targets=new Set();
  for(const [key,s] of Object.entries(statuses)){
    if(!keys.has(key)||!validInstrumentStatus(s,checks.get(key))||caseStatuses.has(key)&&!same(s,caseStatuses.get(key))||
      !same(s.returnedCheck??null,activeReturns.get(key)??null))return false;
    if(s.replacement){
      const retained=s.replacement.instrument,target=checks.get(retained.checkId);
      if(!target||targets.has(retained.checkId)||target.revision<retained.revision||target.faceCents!==retained.faceCents||
        target.revision===retained.revision&&target.sha256!==retained.sha256)return false;
      targets.add(retained.checkId);links.set(key,retained.checkId);
    }
  }
  const visited=new Set();
  for(const start of links.keys()){
    const path=new Set();let at=start;
    while(links.has(at)&&!visited.has(at)){
      if(path.has(at))return false;
      path.add(at);at=links.get(at);
    }
    for(const key of path)visited.add(key);
  }
  for(const check of checks.values()){
    const s=statuses[check.checkId];
    available+=BigInt(s?.availableCents??check.remainingCents);disputed+=BigInt(s?.disputedCents??0);superseded+=BigInt(s?.supersededCents??0);returned+=BigInt(s?.returnedHeldCents??0);
  }
  return checks.size===group.items.length&&String(available)===group.availableCents&&String(disputed)===group.disputedCents&&String(superseded)===group.supersededCents&&
    (activeReturns.size?group.returnedHeldCents===String(returned):!Object.hasOwn(group,'returnedHeldCents'));
}
export function learnedReleaseDate(status,date,learnedDate,officeToday){
  if(!status?.stop&&!status?.returnedCheck)return {};
  if(status.stop&&(!validDueDate(date)||date>=status.stop.stopDate))throw Error('A reported release must predate the recorded stop.');
  if(status.returnedCheck&&(!validDueDate(date)||date>=status.returnedCheck.returnDate))throw Error('A reported release must predate the bank return.');
  if(!validDueDate(learnedDate)||learnedDate<date||learnedDate>officeToday)throw Error('Enter the actual date the release was learned, from its release date through today.');
  return {learnedDate};
}
export function instrumentCommand(report,form,target){
  if(!report.case||!report.canManageInstrument)throw Error('Reopen this case to review access to check status.');
  const s=report.instrumentStatus,head={expectedRevision:report.revision,expectedSha256:report.sha256,action:form.action};
  if(form.action==='link_replacement_check'){
    if(!s.stop||s.replacement||!target||target.checkId===report.caseId||target.claimId!==report.case.claimId||target.jobId!==report.case.jobId||
      target.branchId!==report.case.branchId||target.sha256!==form.replacementSha256)throw Error('Select a different current check from this same claim.');
    return {...head,stopSha256:s.stop.event.sha256,replacementCheckId:target.checkId,replacementRevision:target.revision,
      replacementSha256:target.sha256,sourceReference:collectionText(form.sourceReference,200,'the replacement source')};
  }
  const reason=collectionText(form.reason,500,'the source-supported reason');
  if(form.action==='void_replacement_link'){
    if(!s.replacement||form.linkSha256!==s.replacement.event.sha256)throw Error('Review the current replacement link.');
    return {...head,reason,linkSha256:form.linkSha256,sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  }
  const evidence=collectionEvidence(form.evidence);
  if(form.action==='void_check_stop'){
    if(!s.stop||s.replacement||s.stop.event.sha256!==form.stopSha256)throw Error('Review the active stop and correct its replacement link first.');
    return {...head,stopSha256:form.stopSha256,reason,evidence};
  }
  if(form.action!=='record_check_stop'||s.stop||!validDueDate(form.stopDate)||form.stopDate<report.currentCheck.checkDate||form.stopDate>report.documentChecklist.asOfDate)throw Error('Use the actual stop date from the check issue date through today.');
  return {...head,checkRevision:report.currentCheck.revision,checkSha256:report.currentCheck.sha256,stopDate:form.stopDate,reason,evidence};
}
export function verifyInstrumentHistory(raw,s,check,events){
  if(!validInstrumentStatus(s,check))return false;
  const stops=[],replacements=[];let stop=null,replacement=null;
  for(const e of events){
    if(!['record_check_stop','link_replacement_check','void_check_stop','void_replacement_link'].includes(e.action))continue;
    if(!validInstrumentChange(e))return false;
    const d=e.data,a={actor:e.actor,createdAt:e.createdAt,event:pinEvent(e)};
    if(e.action==='record_check_stop'){
      if(stop||d.instrument.checkId!==check.checkId)return false;
      stop={...d,...a,status:'recorded',voided:null};stops.push(stop);
    }else if(e.action==='link_replacement_check'){
      if(!stop||replacement||!same(d.stop,stop.event))return false;
      replacement={...d,...a,status:'recorded',voided:null};replacements.push(replacement);
    }else if(e.action==='void_replacement_link'){
      if(!replacement||d.linkSha256!==replacement.event.sha256)return false;
      Object.assign(replacement,{status:'voided',voided:{reason:d.reason,sourceReference:d.sourceReference,...a}});replacement=null;
    }else{
      if(!stop||replacement||d.stopSha256!==stop.event.sha256)return false;
      Object.assign(stop,{status:'voided',voided:{reason:d.reason,evidence:d.evidence,...a}});stop=null;
    }
  }
  if(!same(stop,s.stop)||!same(replacement,s.replacement))return false;
  return raw?same(raw.stops,stops)&&same(raw.replacements,replacements):!stops.length&&!replacements.length;
}
