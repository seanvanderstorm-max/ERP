import React from 'react';
export default function CashPlanOrigin({plan,onOpen}){
  if(!plan.parent)return null;
  return <div className="protected-notice"><strong>{plan.scenario?'What-if scenario':'Related forecast'}</strong>
    <p>Based on saved edition {plan.parent.revision} of the parent plan.</p>
    <button type="button" className="text-button" onClick={()=>onOpen(plan.parent.id)}>Open current parent forecast</button>
    <details><summary>Parent edition reference</summary><p>{plan.parent.sha256}</p></details></div>;
}
