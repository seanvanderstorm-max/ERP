// Unconnected comparison of manually declared information. References and pairing
// are supplied by the operator and do not establish authenticity or legal authority.
const invalid=()=>{throw Error('The declared supplement reconciliation could not be verified.');};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)&&v.isWellFormed()?v:invalid();
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v)?v:invalid();
const supplementKeys=['id','requestedCents','responseStatus','responseCents','evidenceReference'];
const changeKeys=['id','declaredStatus','amountCents','evidenceReference'];

/** Compare declared facts only; do not treat an insurer response as a contract change. */
export function reconcileDeclaredSupplementChanges(input){
 if(!exact(input,['currency','pairing','supplementSource','contractSource','supplements','changes','pairs'])||input.currency!=='USD'||input.pairing!=='operator_declared')return invalid();
 const supplementSource=text(input.supplementSource,200),contractSource=text(input.contractSource,200);
 if(!Array.isArray(input.supplements)||!Array.isArray(input.changes)||!Array.isArray(input.pairs)||input.supplements.length>1000||input.changes.length>1000||input.pairs.length>1000)return invalid();
 const supplements=new Map(),changes=new Map();
 for(const item of input.supplements){
  if(!exact(item,supplementKeys))return invalid();
  const id=text(item.id,100),requestedCents=cents(item.requestedCents),evidenceReference=text(item.evidenceReference,200);
  if(supplements.has(id)||!['pending','approved','partially_approved','denied','unknown'].includes(item.responseStatus))return invalid();
  const responseCents=item.responseCents===null?null:cents(item.responseCents);
  if(['pending','unknown'].includes(item.responseStatus)&&responseCents!==null)return invalid();
  if(['approved','partially_approved','denied'].includes(item.responseStatus)&&responseCents===null)return invalid();
  supplements.set(id,{id,requestedCents,responseStatus:item.responseStatus,responseCents,evidenceReference});
 }
 for(const item of input.changes){
  if(!exact(item,changeKeys))return invalid();
  const id=text(item.id,100),amountCents=cents(item.amountCents),evidenceReference=text(item.evidenceReference,200);
  if(changes.has(id)||!['draft','signed','unknown'].includes(item.declaredStatus))return invalid();
  changes.set(id,{id,amountCents,declaredStatus:item.declaredStatus,evidenceReference});
 }
 if(!supplements.size&&!changes.size)return invalid();
 const pairedSupplements=new Set(),pairedChanges=new Set(),comparisons=[];
 for(const pair of input.pairs){
  if(!exact(pair,['supplementId','changeId']))return invalid();
  const supplementId=text(pair.supplementId,100),changeId=text(pair.changeId,100),supplement=supplements.get(supplementId),change=changes.get(changeId);
  if(!supplement||!change||pairedSupplements.has(supplementId)||pairedChanges.has(changeId))return invalid();
  pairedSupplements.add(supplementId);pairedChanges.add(changeId);
  const flags=[];
  if(supplement.responseCents===null)flags.push('insurer_response_unresolved');
  else if(supplement.responseCents!==change.amountCents)flags.push('response_and_change_amount_differ');
  // A declared status is not proof of a carrier decision. Flag cases where
  // its ordinary meaning conflicts with the amounts, without correcting them.
  if(supplement.requestedCents==='0')flags.push('zero_requested_amount_review');
  if(supplement.responseCents!==null&&supplement.requestedCents!=='0'){
   const requested=BigInt(supplement.requestedCents),response=BigInt(supplement.responseCents);
   if(supplement.responseStatus==='approved'&&response!==requested||supplement.responseStatus==='partially_approved'&&(response===0n||response>=requested))flags.push('response_status_amount_review');
  }
  if(supplement.responseCents!==null&&BigInt(supplement.responseCents)>BigInt(supplement.requestedCents))flags.push('response_exceeds_request_review');
  if(supplement.responseStatus==='denied'&&supplement.responseCents!=='0')flags.push('denied_response_amount_review');
  if(supplement.responseStatus==='denied')flags.push('denied_response_requires_review');
  // A caller-declared signature is not verified legal authority.
  flags.push('contract_change_authority_unresolved');
  comparisons.push({supplement,change,flags});
 }
 return {format:'roofus-declared-supplement-reconciliation-v1',currency:'USD',sourceAuthority:'caller_declared_unverified',pairing:'operator_declared_not_verified',supplementSource,contractSource,comparisons,unpairedSupplements:[...supplements.values()].filter(x=>!pairedSupplements.has(x.id)),unpairedChanges:[...changes.values()].filter(x=>!pairedChanges.has(x.id)),legalAuthority:'not_evaluated',contractChangeCreated:false,invoiceCreated:false,revenueRecognized:false,financialEffect:'none'};
}
