import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText} from './mortgage-endorsements.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pin=v=>v&&id(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0&&digest(v.sha256);
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const fields=['lenderName','conditions','maximumCents','termsDate','sourceReference'];
const pinEvent=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const validConditions=v=>text(v)&&v===v.trim()&&v.length<=2000&&!/\p{Cc}/u.test(v.replaceAll('\n',''));
const validTerms=v=>v&&text(v.lenderName)&&validConditions(v.conditions)&&cents(v.maximumCents)&&(v.termsDate===null||validDueDate(v.termsDate))&&text(v.sourceReference);
export function validDrawChange(e){
  const d=e?.data;if(!validTerms(d)||!id(d.drawId))return false;
  if(e.action==='record_draw_terms')return d.drawId===e.id&&text(d.drawReference);
  return e.action==='revise_draw_terms'&&digest(d.termsSha256)&&text(d.reason);
}
export function validDrawState(s){
  if(!s||!Array.isArray(s.items)||s.count!==s.items.length)return false;
  const seen=new Set();
  for(const row of s.items){
    if(!validTerms(row)||!id(row.drawId)||seen.has(row.drawId)||!text(row.drawReference)||!pin(row.terms)||!pin(row.originalTerms)||row.originalTerms.id!==row.drawId||
      !Array.isArray(row.revisions)||!row.revisions.length||![row.matchedCents,row.remainingCents,row.overMatchedCents].every(cents))return false;
    seen.add(row.drawId);let prior=0;
    for(const r of row.revisions){
      if(!validTerms(r)||!pin(r.event)||r.event.revision<=prior||!text(r.actor)||!Number.isFinite(Date.parse(r.createdAt))||(prior===0?r.reason!==null:!text(r.reason)))return false;
      prior=r.event.revision;
    }
    const latest=row.revisions.at(-1),balance=BigInt(row.maximumCents)-BigInt(row.matchedCents);
    if(!same(row.revisions[0].event,row.originalTerms)||!same(latest.event,row.terms)||!fields.every(k=>latest[k]===row[k])||
      row.remainingCents!==String(balance>0n?balance:0n)||row.overMatchedCents!==String(balance<0n?-balance:0n))return false;
  }
  return true;
}
export function drawTermsCommand(report,form){
  if(!report.canManageDraws||!report.case)throw Error('Reopen the mortgage case to review draw access.');
  const conditions=form.conditions.replace(/\r\n?/g,'\n').trim();
  if(!validConditions(conditions))throw Error('Enter the sourced draw conditions in 1 to 2,000 characters.');
  if(!form.maximum.trim())throw Error('Enter the stated draw maximum, including zero when applicable.');
  const maximumCents=dollarsToCents(form.maximum.trim());
  if(!cents(maximumCents))throw Error('Enter a nonnegative draw maximum within 15 whole cents digits.');
  const termsDate=form.termsDate||null;
  if(termsDate&&(!validDueDate(termsDate)||termsDate>report.documentChecklist.asOfDate))throw Error('Enter the stated terms date through today in Texas.');
  const facts={expectedRevision:report.revision,expectedSha256:report.sha256,lenderName:collectionText(form.lenderName,200,'the lender named on the terms'),
    conditions,maximumCents,termsDate,sourceReference:collectionText(form.sourceReference,200,'the draw terms source')};
  if(form.drawId){
    const row=report.draws.items.find(d=>d.drawId===form.drawId);
    if(!row||row.terms.sha256!==form.termsSha256)throw Error('Review the latest terms before revising this draw.');
    return {...facts,action:'revise_draw_terms',drawId:row.drawId,termsSha256:row.terms.sha256,reason:collectionText(form.reason,500,'the reason for revising the terms')};
  }
  return {...facts,action:'record_draw_terms',drawReference:collectionText(form.drawReference,100,'the draw reference')};
}
export function verifyDrawSources(state,events,hasMatches=false){
  const draws=new Map();
  for(const e of events){
    if(!['record_draw_terms','revise_draw_terms'].includes(e.action))continue;
    if(!validDrawChange(e))return false;
    const d=e.data,p=pinEvent(e),base=Object.fromEntries(fields.map(k=>[k,d[k]])),entry={...base,reason:d.reason??null,actor:e.actor,createdAt:e.createdAt,event:p};
    if(e.action==='record_draw_terms'){
      if(draws.has(d.drawId))return false;
      draws.set(d.drawId,{drawReference:d.drawReference,originalTerms:p,terms:p,revisions:[entry]});continue;
    }
    const row=draws.get(d.drawId);if(!row||row.terms.sha256!==d.termsSha256)return false;row.revisions.push(entry);row.terms=p;
  }
  if(!state)return draws.size===0;
  if(!validDrawState(state)||state.count!==draws.size)return false;
  return state.items.every(row=>{
    const facts=draws.get(row.drawId);return facts&&(hasMatches||row.matchedCents==='0')&&Object.keys(facts).every(k=>same(facts[k],row[k]));
  });
}
