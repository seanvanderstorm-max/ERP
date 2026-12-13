import {centsToDollars,dollarsToCents} from './supplement-format.mjs';
import {scopeLineLabel} from './claim-roof-location.mjs';

export const priceKinds={addition:'Addition',deduction:'Deduction',alternate:'Alternate'};
export const priceSourceKey=source=>source.linkId+'|'+source.code;
export const blankPriceLine=(kind='addition')=>({key:crypto.randomUUID(),code:'',label:'',kind,amount:'',sourceKey:'',allocated:''});
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const positive=v=>cents(v)&&v!=='0';
const codeOk=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(v);
const noteOk=(s,max)=>typeof s==='string'&&s.trim()===s&&Boolean(s)&&s.length<=max&&!/\p{Cc}/u.test(s);
export function validAcceptedCounter(c){
  const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
  return Boolean(c&&Number.isSafeInteger(c.decisionRevision)&&c.decisionRevision>0&&sha(c.decisionSha256)&&
    c.counteroffer&&typeof c.counteroffer.id==='string'&&Number.isSafeInteger(c.counteroffer.revision)&&c.counteroffer.revision<c.decisionRevision&&
    c.counteroffer.revision>0&&sha(c.counteroffer.sha256)&&noteOk(c.counterTerms,1000)&&
    (c.proposedNetCents===null||typeof c.proposedNetCents==='string'&&/^(0|-?[1-9]\d{0,14})$/.test(c.proposedNetCents)));
}
function calculate(items){
  const amounts={addition:0n,deduction:0n,alternate:0n};
  for(const item of items)amounts[item.kind]+=BigInt(item.amountCents);
  return {additionsCents:String(amounts.addition),deductionsCents:String(amounts.deduction),alternatesCents:String(amounts.alternate),
    netChangeCents:String(amounts.addition-amounts.deduction)};
}
export function validPricing(p){
  if(!p||!Array.isArray(p.items)||!p.items.length||!noteOk(p.note,500)||!p.totals)return false;
  const seen=new Set();
  for(const l of p.items){
    if(!l||!codeOk(l.code)||seen.has(l.code)||!noteOk(l.label,200)||!Object.hasOwn(priceKinds,l.kind)||!positive(l.amountCents))return false;
    const s=l.sourceAllocation;
    if(s!==undefined&&(!s||l.kind!=='addition'||typeof s.linkId!=='string'||typeof s.code!=='string'||!positive(s.amountCents)||BigInt(s.amountCents)>BigInt(l.amountCents)))return false;
    seen.add(l.code);
  }
  const sums=calculate(p.items);return Object.keys(sums).every(k=>p.totals[k]===sums[k]);
}
export function validPricingReport(r){
  if(!r||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256)||
    r.editable!==undefined&&typeof r.editable!=='boolean'||r.acceptedCounter!=null&&!validAcceptedCounter(r.acceptedCounter)||
    r.pricing!==null&&!validPricing(r.pricing)||!Array.isArray(r.candidates))return false;
  const seen=new Set();
  return r.candidates.every(c=>{
    if(!c||typeof c.linkId!=='string'||typeof c.code!=='string'||seen.has(priceSourceKey(c))||
      !cents(c.sourceCents)||!cents(c.committedElsewhereCents)||!cents(c.availableCents)||
      BigInt(c.sourceCents)!==BigInt(c.committedElsewhereCents)+BigInt(c.availableCents))return false;
    seen.add(priceSourceKey(c));return true;
  });
}
export function savedPriceDraft(report){
  return {note:'',items:report.pricing?report.pricing.items.map(l=>({...blankPriceLine(l.kind),code:l.code,label:l.label,amount:centsToDollars(l.amountCents),
    sourceKey:l.sourceAllocation?priceSourceKey(l.sourceAllocation):'',allocated:l.sourceAllocation?centsToDollars(l.sourceAllocation.amountCents):''})):[blankPriceLine()]};
}
export function pricingLockMessage(report){
  return report.decisionStatus==='declined'?'Pricing is closed because the customer declined this amendment.':'Pricing is locked while signature evidence is under review or signed.';
}
export function priceRequest(report,draft){
  if(report.editable===false)throw Error(pricingLockMessage(report));
  const codes=new Set(),used=new Map();
  const items=draft.items.map((l,i)=>{
    const code=l.code.trim().toUpperCase(),label=l.label.trim(),amountCents=dollarsToCents(l.amount.trim()),kind=l.kind;
    if(!codeOk(code)||codes.has(code)||!noteOk(label,200)||!positive(amountCents)||!Object.hasOwn(priceKinds,kind))
      throw Error('Enter a unique code, description and positive amount for price line '+(i+1)+'.');
    codes.add(code);
    const item={code,label,kind,amountCents};
    if(l.sourceKey){
      const s=report.candidates.find(c=>priceSourceKey(c)===l.sourceKey);
      const amount=dollarsToCents(l.allocated.trim());
      if(kind!=='addition'||!s||!positive(amount)||BigInt(amount)>BigInt(amountCents))
        throw Error('Enter a positive source allocation up to the addition price.');
      const cumulative=(used.get(l.sourceKey)??0n)+BigInt(amount);
      if(cumulative>BigInt(s.availableCents))throw Error('Allocated amounts exceed the available balance for '+scopeLineLabel(s)+'.');
      used.set(l.sourceKey,cumulative);item.sourceAllocation={linkId:s.linkId,code:s.code,amountCents:amount};
    }
    return item;
  });
  const note=draft.note.trim();
  if(!items.length||!noteOk(note,500))throw Error('Enter at least one price line and a single-line pricing note of up to 500 characters.');
  const body={expectedRevision:report.revision,expectedSha256:report.sha256,note,items};
  if(draft.useCounter){
    const c=report.acceptedCounter;
    if(!validAcceptedCounter(c)||c.decisionSha256!==draft.counterSha256)throw Error('Refresh and select the current accepted counter terms.');
    if(c.proposedNetCents!==null&&c.proposedNetCents!==calculate(items).netChangeCents)throw Error('The net change must equal the amount in the accepted counteroffer.');
    body.acceptedCounter={decisionRevision:c.decisionRevision,decisionSha256:c.decisionSha256};
  }
  return body;
}
