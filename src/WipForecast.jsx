import React from 'react';
import WipReview,{displayWipResult} from './WipReview.jsx';
const stage={kind:'forecast',title:'WIP forecast',description:'Record the approved cost-to-cost policy, eligible costs and forecast at completion. A second reviewer approves the dated forecast. Pending changes are excluded.',
  constants:{method:'cost_to_cost',pendingChanges:'exclude'},fields:[
    {key:'forecastCents',label:'Forecast eligible cost at completion (USD)',money:true},
    {key:'policyReference',label:'Accounting policy reference'},
    {key:'eligibleCostRules',label:'Eligibility rules for actual and forecast costs'},
    {key:'exclusions',label:'Excluded costs, disputed items and pending changes'}],
  result:r=><>{displayWipResult(r,[['policyReference','Policy reference'],['forecastCents','Forecast eligible cost',true],['eligibleCostRules','Eligible costs'],['exclusions','Exclusions']])}
    {r.forecastLoss&&<p role="status">The forecast exceeds contract consideration. Controller loss review is required.</p>}</>};
export default function WipForecast(props){return <WipReview {...props} stage={stage}/>;}
