import React from 'react';
import WipReview,{displayWipResult} from './WipReview.jsx';
const stage={kind:'measurement',grant:'shadow:read',title:'WIP earned review',
  description:'Measure cumulative earned consideration against the accepted forecast at this cutoff. A dated review keeps the previous estimate and the signed change. Posted job costs include recorded supplier expense rows and reversals.',
  fields:[{key:'source',label:'Cumulative cost source',options:[['document','Documented job cost register'],['posted','Posted job AP costs']]},
    {key:'documentedCents',label:'Documented register total (USD, zero for posted costs)',money:true,initial:'0.00'},
    {key:'excludedCents',label:'Costs excluded by the approved policy (USD)',money:true,initial:'0.00'},
    {key:'costRegisterReference',label:'Cost register or posted cost review reference'},
    {key:'eligibilityReason',label:'How cost eligibility and cutoff were verified'}],
  result:r=>displayWipResult(r,[['registerReference','Cost evidence'],['forecastCents','Eligible cost forecast',true],['grossCostCents','Selected costs',true],
    ['postedCostCents','Posted job AP costs',true],['excludedCents','Excluded costs',true],['eligibleActualCents','Eligible costs to date',true],
    ['priorEarnedCents','Previously approved earned estimate',true],['cumulativeEarnedCents','Cumulative earned estimate',true],['changeFromPriorCents','Change from previous estimate',true]])};
export default function WipMeasurement(props){return <WipReview {...props} stage={stage}/>;}
