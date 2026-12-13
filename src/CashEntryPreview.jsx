import React from 'react';
import CashDelayPreview from './CashDelayPreview.jsx';
import {dollarsToCents,showCents} from './lib/inventory-money.mjs';

const parsed=value=>{try{return BigInt(dollarsToCents(value));}catch{return null;}};
export default function CashEntryPreview({action,values,plan}){
  if(action==='schedule_payroll'){
    const net=parsed(values.netPayCents),withheld=parsed(values.withholdingCents),employer=parsed(values.employerTaxCents);
    if(net==null||withheld==null||employer==null)return null;
    return <p aria-live="polite">Net cash on payday · {showCents(net)} · Available for separate remittance planning · {showCents(withheld+employer)}</p>;
  }
  if(action==='plan_debt_service'){
    const principal=parsed(values.principalCents),interest=parsed(values.interestCents);
    if(principal==null||interest==null)return null;
    return <p aria-live="polite">Total debt payment · {showCents(principal+interest)} · Principal {showCents(principal)} · Interest {showCents(interest)}</p>;
  }
  if(action==='defer_crew_cash')return <CashDelayPreview line={plan?.lines?.find(l=>l.id===values.line?.id)} weeks={values.weeks} plan={plan}/>;
  if(action==='stress_supplier_cash'&&values.priceBps!==undefined&&values.termDays!==undefined){
    const bps=Number(values.priceBps),days=Number(values.termDays);
    const line=plan?.lines?.find(row=>row.id===values.line?.id);
    if(!line||!Number.isSafeInteger(bps)||bps< -9999||bps>100000||!Number.isSafeInteger(days)||Math.abs(days)>365)return null;
    const amount=(BigInt(line.amountCents)*(10000n+BigInt(bps))+5000n)/10000n;
    const next=new Date(Date.parse(line.date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
    return <p aria-live="polite">Supplier price assumption · {bps/100}% · Cash date shift · {days} days<br/>
      {showCents(line.amountCents)} on {line.date} → {showCents(amount)} on {next}
      {next<plan.startOn&&' · Past due, included in the first week'}
      {next>plan.weeks.at(-1).endOn&&' · After this forecast horizon'}</p>;
  }
  if(action==='hold_mortgage_receipt'){
    const line=plan?.lines?.find(row=>row.id===values.line?.id),held=parsed(values.heldCents);
    if(!line||held==null||held>BigInt(line.amountCents))return null;
    return <p aria-live="polite">Awaiting endorsement · {showCents(held)} · Receipt available before endorsement · {showCents(BigInt(line.amountCents)-held)}</p>;
  }
  if(action==='split_invoice_payers'){
    const line=plan?.lines?.find(row=>row.id===values.line?.id);
    const carrier=parsed(values.carrierCents);
    if(!line||carrier==null)return null;
    const remaining=BigInt(line.amountCents)-carrier;
    return remaining<0n?<p role="status">Carrier share exceeds the planned receipt by {showCents(-remaining)}.</p>:
      <p aria-live="polite">Planned receipt {showCents(line.amountCents)} · Carrier {showCents(carrier)} · Homeowner {showCents(remaining)}</p>;
  }
  return null;
}
