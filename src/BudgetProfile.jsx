import React from 'react';
import {GroupTable} from './GroupTables.jsx';
export default function BudgetProfile({event,months}){
  const profile=event.result.profile;
  if(!profile)return null;
  const rows=profile.weights.map((w,i)=>({month:months[i],share:(w/100).toFixed(2)+'%'}));
  return <section aria-label="Monthly seasonality shares"><h4>{profile.label} · {profile.code}</h4>
    <GroupTable title="Monthly seasonality shares" rows={rows} columns={[['month','Fiscal month'],['share','Share of annual target']]}/>
  </section>;
}
