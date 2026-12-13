import React from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';
import {cashValueInputs,cashValueNames,depreciationInputs,hasCashValueFacts,hasDepreciation,hasTaxFacts,lineCashValueCheck,sourceDifference,taxInputs} from './lib/claim-line-financial-facts.mjs';

function MoneyFields({inputs,line,index,onChange}){
  return inputs.map(([key,,name])=><label key={key}>{name} (USD)<input aria-label={name+' '+index} inputMode="decimal" value={line[key]}
    onChange={e=>onChange(line.key,key,e.target.value)}/></label>);
}
function SourceAmounts({inputs,line}){
  return inputs.map(([,key,name])=><React.Fragment key={key}><br/>{name} {line[key]===undefined?'not provided':signedDollars(line[key])}</React.Fragment>);
}

export function LineTaxFields({line,index,onChange}){
  return <details><summary>Line tax and basis</summary>
    <MoneyFields inputs={taxInputs} {...{line,index,onChange}}/>
    <label>Tax basis<input aria-label={'Tax basis '+index} maxLength={200} value={line.taxBasis} onChange={e=>onChange(line.key,'taxBasis',e.target.value)}/></label>
  </details>;
}
export function LineTaxSource({line,show=hasTaxFacts(line)}){
  if(!show)return null;
  return <><SourceAmounts inputs={taxInputs} line={line}/>
    <br/>Tax basis {line.taxBasis??'not provided'}</>;
}

export function LineDepreciationFields(props){
  return <details><summary>Line depreciation</summary><MoneyFields inputs={depreciationInputs} {...props}/></details>;
}
export function LineCashValueFields(props){
  return <details><summary>Line cash value check</summary><MoneyFields inputs={cashValueInputs} {...props}/></details>;
}
export function LineCashValueSource({line,check}){
  if(!hasCashValueFacts(line))return null;
  const result=check??lineCashValueCheck(line);
  let explanation='Matches stated ACV';
  if(result.status==='unknown')explanation='Missing '+result.missing.map(key=>cashValueNames[key]).join(', ');
  if(result.status==='difference'){
    const amount=BigInt(result.differenceCents);
    explanation='Calculated ACV '+signedDollars(String(amount<0n?-amount:amount))+(amount>0n?' above':' below')+' stated ACV';
  }
  return <><SourceAmounts inputs={cashValueInputs} line={line}/><br/><strong>Cash value check</strong> · {explanation}</>;
}
export function LineDepreciationSource({line,show=hasDepreciation(line)}){
  return show?<SourceAmounts inputs={depreciationInputs} line={line}/>:null;
}
export function LineDepreciationDifference({carrier,contractor}){
  if(!hasDepreciation(carrier)&&!hasDepreciation(contractor))return <>—</>;
  return depreciationInputs.map(([,key,name])=>{
    const a=carrier?.[key],b=contractor?.[key];
    return <div key={key}>{name.split(' ')[0]} {a===undefined||b===undefined?'not stated by both sources':sourceDifference(a,b)}</div>;
  });
}
export function LineTaxDifference({carrier,contractor}){
  if(!hasTaxFacts(carrier)&&!hasTaxFacts(contractor))return <>—</>;
  const a=carrier?.taxCents,b=contractor?.taxCents,ab=carrier?.taxBasisCents,bb=contractor?.taxBasisCents;
  return <>{a===undefined||b===undefined?'Tax not stated by both sources':sourceDifference(a,b)}
    {(ab!==undefined||bb!==undefined)&&<><br/>{ab===undefined||bb===undefined?'Taxable amount not stated by both sources':'Taxable amount difference '+sourceDifference(ab,bb)}</>}
    {carrier?.taxBasis!==contractor?.taxBasis&&<><br/>{carrier?.taxBasis&&contractor?.taxBasis?'Basis wording differs':'Basis wording missing from one source'}</>}</>;
}
