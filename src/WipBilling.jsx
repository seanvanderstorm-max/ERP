import React from 'react';
import WipReview,{displayWipResult} from './WipReview.jsx';
const stage={kind:'billing',grant:'ar-shadow:read',title:'WIP billing reconciliation',
  description:'Compare customer billings before sales tax with accepted earned work for the same cutoff. Include retainage already billed in the gross billings amount. Credits and posted reversals reduce the posted total.',
  fields:[{key:'source',label:'Cumulative billings source',options:[['document','Documented billing register'],['posted','Posted contract AR billings']]},
    {key:'documentedCents',label:'Documented billings before tax (USD, zero for posted billings)',money:true,initial:'0.00'},
    {key:'includedRetainageCents',label:'Retainage already included in gross billings (USD)',money:true,initial:'0.00'},
    {key:'billingReference',label:'Billing register or posted invoice reference'},{key:'reconciliationNotes',label:'Cutoff and reconciliation findings'}],
  result:r=><>{displayWipResult(r,[['reference','Billing evidence'],['billedBeforeTaxCents','Gross billings before tax',true],
    ['postedBillingsCents','Posted contract billings',true],['retainedIncludedCents','Included retainage',true],
    ['cumulativeEarnedCents','Earned at cutoff',true],['position','Billing position'],['underbilledCents','Underbilled',true],['overbilledCents','Overbilled',true]])}
    {r.exception&&<p role="status">{r.exception}</p>}</>};
export default function WipBilling(props){return <WipReview {...props} stage={stage}/>;}
