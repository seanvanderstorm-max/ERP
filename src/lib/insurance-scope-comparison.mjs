// Unconnected comparison of operator-normalized, manually paired declarations.
// It does not interpret proprietary estimate codes or authenticate either source.
// quantityMilli is thousandths of a declared unit; cents are declared USD line totals, not unit prices.
const invalid=()=>{throw Error('The declared scope comparison could not be verified.');};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)&&v.isWellFormed()?v:invalid();
const whole=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v)?BigInt(v):invalid();
const sourceKeys=['sourceReference','lines'];
const lineKeys=['lineId','matchKey','unit','quantityMilli','replacementCents','depreciationCents','taxCents','excluded','evidenceReference'];

function normalizeSide(side){
 if(!exact(side,sourceKeys)||!Array.isArray(side.lines)||side.lines.length>1000)return invalid();
 const sourceReference=text(side.sourceReference,200),ids=new Set(),matches=new Set();
 const lines=side.lines.map(item=>{
  if(!exact(item,lineKeys)||typeof item.excluded!=='boolean')return invalid();
  const lineId=text(item.lineId,100),matchKey=text(item.matchKey,100),unit=text(item.unit,40),evidenceReference=text(item.evidenceReference,200);
  if(ids.has(lineId)||matches.has(matchKey))return invalid();ids.add(lineId);matches.add(matchKey);
  return {lineId,matchKey,unit,quantityMilli:whole(item.quantityMilli),replacementCents:whole(item.replacementCents),depreciationCents:whole(item.depreciationCents),taxCents:whole(item.taxCents),excluded:item.excluded,evidenceReference};
 });
 return {sourceReference,lines};
}

/** Pairing is explicitly supplied by the operator; equal keys are not proof of equivalent scope. */
export function compareDeclaredInsuranceScopes(input){
 if(!exact(input,['insurer','contractor','pairing','currency'])||input.pairing!=='operator_declared'||input.currency!=='USD')return invalid();
 const insurer=normalizeSide(input.insurer),contractor=normalizeSide(input.contractor);
 if(!insurer.lines.length&&!contractor.lines.length)return invalid();
 const right=new Map(contractor.lines.map(line=>[line.matchKey,line]));
 const differences=[];
 for(const left of insurer.lines){
  const match=right.get(left.matchKey);right.delete(left.matchKey);
  if(!match){differences.push({matchKey:left.matchKey,code:'no_contractor_counterpart',insurerLineId:left.lineId,contractorLineId:null,insurerEvidenceReference:left.evidenceReference,contractorEvidenceReference:null});continue;}
  const base={matchKey:left.matchKey,insurerLineId:left.lineId,contractorLineId:match.lineId,insurerEvidenceReference:left.evidenceReference,contractorEvidenceReference:match.evidenceReference};
  if(left.unit!==match.unit)differences.push({...base,code:'unit_mismatch',insurerValue:left.unit,contractorValue:match.unit});
  else if(left.quantityMilli!==match.quantityMilli)differences.push({...base,code:'quantity_mismatch',insurerValue:left.quantityMilli.toString(),contractorValue:match.quantityMilli.toString()});
  for(const [field,code] of [['replacementCents','replacement_mismatch'],['depreciationCents','depreciation_mismatch'],['taxCents','tax_mismatch']])if(left[field]!==match[field])differences.push({...base,code,insurerValue:left[field].toString(),contractorValue:match[field].toString()});
  if(left.excluded!==match.excluded)differences.push({...base,code:'exclusion_mismatch',insurerValue:left.excluded,contractorValue:match.excluded});
 }
 for(const item of right.values())differences.push({matchKey:item.matchKey,code:'no_insurer_counterpart',insurerLineId:null,contractorLineId:item.lineId,insurerEvidenceReference:null,contractorEvidenceReference:item.evidenceReference});
 return {format:'roofus-declared-insurance-scope-comparison-v1',currency:'USD',sourceAuthority:'caller_declared_unverified',pairing:'operator_declared_not_verified',insurerSource:insurer.sourceReference,contractorSource:contractor.sourceReference,insurerLineCount:insurer.lines.length,contractorLineCount:contractor.lines.length,differences,coverageDecision:'not_evaluated',financialEffect:'none',contractChangeCreated:false,revenueRecognized:false};
}
