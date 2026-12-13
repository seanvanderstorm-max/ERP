import React from 'react';
import {showCents} from './lib/inventory-money.mjs';

export default function CashSupplierSchedule({plan}){
  const supplier=plan.lines.filter(l=>l.direction==='outflow'&&['bill','purchase'].includes(l.sourceKind));
  if(!supplier.length)return null;
  return <details><summary>Supplier payment schedule</summary>
    <div className="cash-week-scroll"><table aria-label="Supplier payment schedule"><thead><tr>
      <th scope="col">Due week</th><th scope="col">Vendor bills</th><th scope="col">Outstanding purchase commitments</th><th scope="col">Total supplier cash</th>
    </tr></thead><tbody>{plan.weeks.map((w,i)=>{
      const items=supplier.filter(l=>l.date<=w.endOn&&(i===0||l.date>=w.startOn)&&l.confidence!=='scenario');
      const sum=kind=>items.filter(l=>l.sourceKind===kind).reduce((n,l)=>n+BigInt(l.amountCents),0n);
      const billed=sum('bill'),open=sum('purchase');
      if(!items.length)return null;
      return <tr key={w.startOn}><th scope="row">{w.startOn}</th><td>{showCents(billed)}</td><td>{showCents(open)}</td><td>{showCents(billed+open)}</td></tr>;
    })}</tbody></table></div></details>;
}
