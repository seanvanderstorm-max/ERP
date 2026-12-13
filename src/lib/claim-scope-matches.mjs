import {scopeLineKey,validStoredRoofLocation} from './claim-roof-location.mjs';

const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const money=s=>typeof s==='string'&&/^(0|[1-9]\d{0,14})$/.test(s);
const numbered=n=>Number.isSafeInteger(n)&&n>0;
export function validCandidate(c){
  return Boolean(c&&c.line&&typeof c.line.code==='string'&&typeof c.line.description==='string'&&money(c.line.amountCents)&&
    validStoredRoofLocation(c.line)&&c.key===scopeLineKey(c.line.code,c.line.roofLocation));
}
export function validPin(ref){
  return Boolean(ref&&numbered(ref.revision)&&hash(ref.sha256)&&typeof ref.sourceReference==='string');
}
export function validScopeMatch(m){
  return Boolean(m&&typeof m.id==='string'&&numbered(m.revision)&&hash(m.sha256)&&['active','stale','withdrawn'].includes(m.status)&&
    validPin(m.carrierSource)&&validPin(m.contractorSource)&&validCandidate(m.carrier)&&validCandidate(m.contractor)&&
    m.differenceCents===String(BigInt(m.contractor.line.amountCents)-BigInt(m.carrier.line.amountCents))&&
    typeof m.basis==='string'&&typeof m.reviewedBy==='string'&&typeof m.reviewedAt==='string'&&
    (m.status==='withdrawn'?m.withdrawal&&typeof m.withdrawal.basis==='string'&&numbered(m.withdrawal.revision)&&hash(m.withdrawal.sha256):m.withdrawal===null));
}
export function validScopeMatchReport(r){
  return Boolean(r&&Number.isSafeInteger(r.revision)&&r.revision>=0&&(r.revision===0?r.sha256===null:hash(r.sha256))&&
    [r.carrier,r.contractor].every(s=>s===null||validPin(s))&&['carrierCandidates','contractorCandidates'].every(k=>
      Array.isArray(r[k])&&r[k].every(validCandidate)&&new Set(r[k].map(c=>c.key)).size===r[k].length)&&
    Array.isArray(r.matches)&&r.matches.every(m=>validScopeMatch(m)&&m.status==='active')&&
    ['carrier','contractor'].every(side=>{const keys=[...r[side+'Candidates'].map(c=>c.key),...r.matches.map(m=>m[side].key)];return new Set(keys).size===keys.length;}));
}
export function validMatchHistory(page,before,validate=validScopeMatch){
  if(!page||!Array.isArray(page.items)||!page.items.every(validate))return false;
  let previous=before??Infinity;
  for(const match of page.items){if(match.revision>=previous)return false;previous=match.revision;}
  return page.nextBeforeRevision===null||(page.items.length>0&&page.nextBeforeRevision===previous);
}
