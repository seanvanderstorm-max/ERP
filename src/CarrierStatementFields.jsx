import React from 'react';
import {statementFields,statementAmounts,statementArithmetic} from './lib/carrier-statement-form.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

function TieOut({check}){
  if(!check||check.status==='unknown')return null;
  if(check.status==='matches')return <p>RCV less both depreciation amounts matches the stated ACV.</p>;
  const difference=BigInt(check.differenceCents);
  return <p>RCV less both depreciation amounts is <strong>{signedDollars(String(difference<0n?-difference:difference))}</strong>
    {difference>0n?' above':' below'} the stated ACV.</p>;
}
export function StatementSource({event}){
  return <details><summary>Revision {event.revision} · {event.sourceReference} · {event.statementDate}</summary>
    <dl>{statementFields.map(([field,label])=><React.Fragment key={field}><dt>{label}</dt>
      <dd>{event[field]===null?'Not stated':signedDollars(event[field])}</dd></React.Fragment>)}</dl>
    <TieOut check={event.arithmeticCheck}/>
  </details>;
}
export function StatementFields({draft,setDraft}){
  let check=null;
  try{check=statementArithmetic(statementAmounts(draft));}catch{/* Partial dollar inputs can still be edited. */}
  return <><p>Enter the USD amounts shown on the statement. Leave missing figures blank and enter 0 when the carrier states zero.</p>
    {statementFields.map(([field,label])=><label key={field}>{label}<input inputMode="decimal" value={draft[field]} onChange={e=>{
      const value=e.target.value;setDraft(d=>({...d,[field]:value}));}}/></label>)}
    <TieOut check={check}/>
  </>;
}
