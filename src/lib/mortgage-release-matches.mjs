import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText} from './mortgage-endorsements.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
const id=v=>typeof v==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const cash=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const pin=v=>v&&id(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0&&hash(v.sha256);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const pinEvent=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const validRelease=r=>pin(r)&&r.revision>1&&id(r.checkId)&&text(r.releaseReference)&&text(r.sourceReference)&&validDueDate(r.releaseDate)&&cash(r.amountCents)&&r.amountCents!=='0';
const validMatch=d=>d&&id(d.matchId)&&id(d.drawId)&&text(d.drawReference)&&pin(d.terms)&&validRelease(d.release)&&cash(d.amountCents)&&
  d.amountCents!=='0'&&BigInt(d.amountCents)<=BigInt(d.release.amountCents)&&['partial','final'].includes(d.kind)&&text(d.sourceReference);
export function validMatchChange(e){
  if(e?.action==='match_draw_release')return validMatch(e.data)&&e.data.matchId===e.id&&e.data.release.checkId===e.caseId;
  const d=e?.data;return Boolean(e?.action==='void_draw_match'&&d&&id(d.matchId)&&hash(d.matchSha256)&&text(d.reason)&&text(d.sourceReference));
}
export function validReleaseCandidates(p,caseId,limit,before=null){
  if(!Array.isArray(p?.items)||p.items.length>limit)return false;
  let prior=before??Number.MAX_SAFE_INTEGER;
  const seen=new Set();
  for(const r of p.items){
    const s=r?.release;
    if(!validRelease(s)||s.checkId!==caseId||s.revision>=prior||seen.has(s.id)||!cash(r.matchedCents)||!cash(r.remainingCents)||
      BigInt(s.amountCents)!==BigInt(r.matchedCents)+BigInt(r.remainingCents))return false;
    seen.add(s.id);prior=s.revision;
  }
  return p.nextBeforeRevision===null||p.items.length>0&&p.nextBeforeRevision===prior;
}
export function validMatchBalances(matches,draws,caseId){
  if(!Array.isArray(matches?.items)||matches.count!==matches.items.length)return false;
  const perDraw=new Map(),perRelease=new Map(),pairs=new Set(),ids=new Set(),seenRelease=new Map();
  const drawMap=new Map(draws.items.map(d=>[d.drawId,d]));
  for(const r of matches.items){
    const d=r&&drawMap.get(r.drawId);
    if(!d||!validMatch(r)||ids.has(r.matchId)||r.release.checkId!==caseId||r.drawReference!==d.drawReference||!d.revisions.some(v=>same(v.event,r.terms))||
      !pin(r.match)||r.match.id!==r.matchId||!text(r.actor)||!Number.isFinite(Date.parse(r.createdAt)))return false;
    ids.add(r.matchId);
    const old=seenRelease.get(r.release.revision);if(old&&!same(old,r.release))return false;seenRelease.set(r.release.revision,r.release);
    if(r.status==='voided'){
      const v=r.voided;if(!v||!pin(v.event)||v.event.revision<=r.match.revision||!text(v.actor)||!Number.isFinite(Date.parse(v.createdAt))||!text(v.reason)||!text(v.sourceReference))return false;
      continue;
    }
    const key=r.drawId+'/'+r.release.id;
    if(r.status!=='recorded'||r.voided!==null||pairs.has(key))return false;pairs.add(key);
    const ledger=perDraw.get(r.drawId)??{sum:0n,final:null};if(ledger.final)return false;
    ledger.sum+=BigInt(r.amountCents);if(r.kind==='final')ledger.final=r.match;perDraw.set(r.drawId,ledger);
    const releaseUsed=(perRelease.get(r.release.id)??0n)+BigInt(r.amountCents);if(releaseUsed>BigInt(r.release.amountCents))return false;perRelease.set(r.release.id,releaseUsed);
  }
  return draws.items.every(d=>{
    const ledger=perDraw.get(d.drawId),total=ledger?.sum??0n;
    return d.matchedCents===String(total)&&same(d.finalMatch??null,ledger?.final??null)&&(d.availableToMatchCents??d.remainingCents)===(ledger?.final?'0':d.remainingCents);
  });
}
export function drawMatchCommand(report,draw,form,candidates){
  if(!report.case||!report.canManageDrawMatches)throw Error('Reopen the case to review access to draw release matching.');
  const head={expectedRevision:report.revision,expectedSha256:report.sha256};
  if(form.matchId){
    const r=report.drawMatches.items.find(r=>r.matchId===form.matchId&&r.drawId===draw.drawId);
    if(r?.status!=='recorded'||r.match.sha256!==form.matchSha256)throw Error('Select the current active draw release match.');
    return {...head,action:'void_draw_match',matchId:r.matchId,matchSha256:r.match.sha256,
      reason:collectionText(form.reason,500,'the void reason'),sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  }
  const source=candidates.find(c=>c.release.sha256===form.releaseSha256),available=draw.availableToMatchCents??draw.remainingCents;
  if(!source||source.release.checkId!==report.caseId||draw.finalMatch||!['partial','final'].includes(form.kind))throw Error('Select a release and a draw with matching capacity.');
  if(report.drawMatches.items.some(r=>r.drawId===draw.drawId&&r.status==='recorded'&&r.release.id===source.release.id))throw Error('This release already has an active match on the draw.');
  const amountCents=dollarsToCents(form.amount.trim());
  if(!cash(amountCents)||amountCents==='0'||BigInt(amountCents)>BigInt(available)||BigInt(amountCents)>BigInt(source.remainingCents))
    throw Error('Enter a positive amount within both the unused release and the available draw ceiling.');
  return {...head,action:'match_draw_release',drawId:draw.drawId,termsSha256:draw.terms.sha256,releaseRevision:source.release.revision,releaseSha256:source.release.sha256,
    amountCents,kind:form.kind,sourceReference:collectionText(form.sourceReference,200,'the draw match source')};
}
export function verifyMatchSources(matches,draws,events,caseId){
  const terms=new Map(),recorded=new Map(),voided=new Map(),usedByDraw=new Map(),usedByRelease=new Map(),finals=new Set(),pairs=new Set();
  for(const e of events){
    const d=e.data;
    if(['record_draw_terms','revise_draw_terms'].includes(e.action))terms.set(d.drawId,{pin:pinEvent(e),maximum:d.maximumCents});
    if(e.action==='match_draw_release'){
      const term=terms.get(d.drawId),key=d.drawId+'/'+d.release?.id;
      if(!validMatchChange(e)||!term||!cash(term.maximum)||!same(d.terms,term.pin)||finals.has(d.drawId)||pairs.has(key))return false;
      const n=BigInt(d.amountCents),drawUsed=(usedByDraw.get(d.drawId)??0n)+n,releaseUsed=(usedByRelease.get(d.release.id)??0n)+n;
      if(drawUsed>BigInt(term.maximum)||releaseUsed>BigInt(d.release.amountCents))return false;
      if(d.kind==='final')finals.add(d.drawId);
      pairs.add(key);usedByDraw.set(d.drawId,drawUsed);usedByRelease.set(d.release.id,releaseUsed);recorded.set(d.matchId,e);
    }
    if(e.action==='void_draw_match'){
      if(!validMatchChange(e)||recorded.get(d.matchId)?.sha256!==d.matchSha256||voided.has(d.matchId))return false;
      const original=recorded.get(d.matchId).data,n=BigInt(original.amountCents);
      usedByDraw.set(original.drawId,usedByDraw.get(original.drawId)-n);usedByRelease.set(original.release.id,usedByRelease.get(original.release.id)-n);
      pairs.delete(original.drawId+'/'+original.release.id);if(original.kind==='final')finals.delete(original.drawId);
      voided.set(d.matchId,e);
    }
  }
  if(!matches)return recorded.size===0&&(!draws||draws.items.every(d=>d.matchedCents==='0'));
  if(!validMatchBalances(matches,draws??{items:[]},caseId)||matches.count!==recorded.size)return false;
  return matches.items.every(r=>{
    const e=recorded.get(r.matchId),v=voided.get(r.matchId);
    return e&&same(r.match,pinEvent(e))&&r.actor===e.actor&&r.createdAt===e.createdAt&&Object.keys(e.data).every(k=>same(e.data[k],r[k]))&&
      (v?r.voided&&r.voided.actor===v.actor&&r.voided.createdAt===v.createdAt&&same(r.voided.event,pinEvent(v))&&
        r.voided.reason===v.data.reason&&r.voided.sourceReference===v.data.sourceReference:r.voided===null);
  });
}
