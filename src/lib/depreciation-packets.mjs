import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {centsToDollars,dollarsToCents} from './supplement-format.mjs';

const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const hash=v=>typeof v==='string'&&/^[a-f\d]{64}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const pin=v=>v&&id(v.id)&&positive(v.revision)&&hash(v.sha256);
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const code=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(v);
const note=v=>v===null||typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=1000&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const distinct=items=>new Set(items).size===items.length;
export const blankRequest=()=>({code:'',description:'',amount:'',evidenceItemIds:[]});
export function packetForm(latest,candidates){
  const evidence=latest?.evidence.filter(p=>candidates.some(c=>c.itemId===p.itemId&&c.completion.event.sha256===p.completion.sha256)).map(p=>p.itemId)??[];
  return {priorPacketSha256:latest?.event.sha256??null,title:latest?.title??'',note:latest?.note??'',reason:'',evidence,
    evidenceDigests:Object.fromEntries(candidates.map(c=>[c.itemId,c.completion.event.sha256])),
    requests:latest?.requests.map(r=>({code:r.code,description:r.description,amount:centsToDollars(r.amountCents),evidenceItemIds:r.evidenceItemIds.filter(i=>evidence.includes(i))}))??[blankRequest()]};
}
function validRequests(rows,selected,maximum,total){
  if(!Array.isArray(rows)||!rows.length||rows.length>200||!distinct(rows.map(r=>r?.code)))return false;
  let sum=0n;
  for(const r of rows){
    if(!r||!code(r.code)||!text(r.description,300)||!cents(r.amountCents)||r.amountCents==='0'||!Array.isArray(r.evidenceItemIds)||!r.evidenceItemIds.length||
      !distinct(r.evidenceItemIds)||!r.evidenceItemIds.every(i=>selected.has(i)))return false;
    sum+=BigInt(r.amountCents);
  }
  return cents(maximum)&&sum<=BigInt(maximum)&&sum.toString()===total;
}
export function validPacketFacts(p){
  if(!p||!positive(p.version)||!text(p.title,200)||!note(p.note)||!(p.version===1?p.reason===null&&p.previous===null:text(p.reason,500)&&pin(p.previous))||
    !pin(p.statement)||!text(p.statement.sourceReference,200)||!validDueDate(p.statement.statementDate)||!cents(p.maximumCents)||p.maximumCents!==p.statement.recoverableDepreciationCents||
    !Array.isArray(p.evidence)||!p.evidence.length||p.evidence.length>200||!Array.isArray(p.pendingRequirements))return false;
  const selected=new Set();
  for(const e of p.evidence){
    if(!e||!id(e.itemId)||selected.has(e.itemId)||!text(e.itemName,200)||!text(e.requirementReference,200)||!pin(e.requirement)||e.requirement.id!==e.itemId||
      !pin(e.completion)||e.completion.revision<=e.requirement.revision||e.note!==null&&!text(e.note,500)||e.completedDate!==null&&!validDueDate(e.completedDate)||!validCollectionEvidence(e.evidence))return false;
    selected.add(e.itemId);
  }
  const outstanding=new Set();
  for(const r of p.pendingRequirements){
    if(!r||!pin(r.requirement)||r.itemId!==r.requirement.id||!text(r.itemName,200)||selected.has(r.itemId)||outstanding.has(r.itemId))return false;
    outstanding.add(r.itemId);
  }
  return validRequests(p.requests,selected,p.maximumCents,p.totalRequestedCents);
}
export function validPacket(p,file){
  return validPacketFacts(p)&&pin(p.event)&&Boolean(p.actor)&&Number.isFinite(Date.parse(p.createdAt))&&p.event.revision>(p.previous?.revision??1)&&
    (!file||same(file.statement,p.statement)&&file.recoverableMaximumCents===p.maximumCents);
}
export function validPacketState(state,file,events){
  const prepared=events?.filter(e=>e.action==='prepare_packet');
  if(!state)return !prepared?.length;
  if(!Number.isSafeInteger(state.count)||state.count<0||state.count===0&&state.latest!==null||state.count>0&&(!validPacket(state.latest,file)||state.latest.version!==state.count))return false;
  if(!prepared)return true;
  let previous=null,cursor=0;const proofEvents=new Map(events.map(e=>[e.sha256,e])),activeRequirements=new Map(),activeProof=new Map();
  for(const [i,e] of prepared.entries()){
    const p=e.data;
    while(cursor<events.length&&events[cursor].revision<e.revision){
      const prior=events[cursor++],d=prior.data;
      if(prior.action==='require_evidence_item')activeRequirements.set(d.itemId,prior);
      else if(prior.action==='record_completion_evidence')activeProof.set(d.itemId,prior.sha256);
      else if(prior.action==='retract_completion_evidence')activeProof.delete(d.itemId);
      else if(prior.action==='withdraw_evidence_item'){activeRequirements.delete(d.itemId);activeProof.delete(d.itemId);}
    }
    if(!validPacketFacts(p)||p.version!==i+1||!same(previous,p.previous)||!same(p.statement,file.statement))return false;
    for(const s of p.evidence){
      const req=proofEvents.get(s.requirement.sha256),proof=proofEvents.get(s.completion.sha256);
      if(!activeRequirements.has(s.itemId)||activeProof.get(s.itemId)!==s.completion.sha256||!req||req.action!=='require_evidence_item'||req.id!==s.itemId||req.revision!==s.requirement.revision||req.data.itemName!==s.itemName||
        req.data.requirementReference!==s.requirementReference||!proof||proof.action!=='record_completion_evidence'||proof.id!==s.completion.id||proof.revision!==s.completion.revision||
        proof.revision>=e.revision||proof.data.itemId!==s.itemId||!same(proof.data.evidence,s.evidence)||proof.data.note!==s.note||proof.data.completedDate!==s.completedDate)return false;
    }
    const included=new Set(p.evidence.map(v=>v.itemId)),remaining=[...activeRequirements.entries()].filter(([k])=>!included.has(k));
    if(remaining.length!==p.pendingRequirements.length||p.pendingRequirements.some(r=>!activeRequirements.has(r.itemId)||activeRequirements.get(r.itemId).sha256!==r.requirement.sha256||
      activeRequirements.get(r.itemId).data.itemName!==r.itemName))return false;
    previous={id:e.id,revision:e.revision,sha256:e.sha256};
  }
  const last=prepared.at(-1);
  return prepared.length===state.count&&(!last||same(state.latest,{...last.data,event:previous,actor:last.actor,createdAt:last.createdAt}));
}
export function packetCommand(report,form,candidates){
  const current=report.requestPackets.latest;if(!report.canPreparePacket||form.priorPacketSha256!==(current?.event.sha256??null))throw Error('Refresh and review the most recent packet before preparing a version.');
  const evidence=form.evidence.map(itemId=>{
    const row=candidates.find(r=>r.itemId===itemId&&r.status==='completed');if(!row||form.evidenceDigests[itemId]!==row.completion.event.sha256)throw Error('Review the selected evidence against the current checklist.');
    return {itemId,completionSha256:row.completion.event.sha256};
  });
  if(!evidence.length||evidence.length>200||!distinct(form.evidence))throw Error('Select 1 to 200 distinct completed evidence items.');
  const requests=form.requests.map(r=>({code:r.code.trim().toUpperCase(),description:collectionText(r.description,300,'the request description'),amountCents:dollarsToCents(r.amount.trim()),evidenceItemIds:[...r.evidenceItemIds].sort()}));
  const total=String(requests.reduce((s,r)=>s+BigInt(r.amountCents),0n));
  if(!validRequests(requests,new Set(form.evidence),report.file.recoverableMaximumCents,total))throw Error('Use unique request codes, positive amounts within the recoverable maximum and at least one selected evidence item per line.');
  const preparedNote=form.note.replace(/\r\n/g,'\n').trim()||null;if(!note(preparedNote))throw Error('Enter a packet note of up to 1,000 characters.');
  return {action:'prepare_packet',expectedRevision:report.revision,expectedSha256:report.sha256,priorPacketSha256:form.priorPacketSha256,title:collectionText(form.title,200,'the packet title'),
    reason:current?collectionText(form.reason,500,'the revision reason'):null,note:preparedNote,evidence,requests};
}
export function validPacketPage(page,before,file){
  if(!Array.isArray(page?.items)||page.items.length>25)return false;
  let last=before??Infinity;
  for(const p of page.items){if(!validPacket(p,file)||p.version>=last)return false;last=p.version;}
  return page.nextBeforeVersion===null||page.items.length>0&&page.nextBeforeVersion===last;
}
function validChanges(rows,before,after,key){
  if(!Array.isArray(rows))return false;
  const prev=new Map(before.map(i=>[i[key],i])),next=new Map(after.map(i=>[i[key],i])),wanted=new Set([...prev.keys(),...next.keys()].filter(k=>!same(prev.get(k),next.get(k))));
  if(wanted.size!==rows.length)return false;
  return rows.every(r=>r&&wanted.delete(r[key])&&same(r.before,prev.get(r[key])??null)&&same(r.after,next.get(r[key])??null)&&
    r.status===(r.before===null?'added':r.after===null?'removed':'changed'));
}
export function validPacketComparison(r,from,to,file){
  return r?.financialEffect==='none'&&validPacket(r.from,file)&&validPacket(r.to,file)&&same(r.from,from)&&same(r.to,to)&&r.from.version<r.to.version&&
    r.requestedDifferenceCents===String(BigInt(r.to.totalRequestedCents)-BigInt(r.from.totalRequestedCents))&&
    validChanges(r.changedRequests,r.from.requests,r.to.requests,'code')&&validChanges(r.changedEvidence,r.from.evidence,r.to.evidence,'itemId');
}
