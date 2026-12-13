import React from 'react';
import {GroupTable} from './GroupTables.jsx';

export default function BudgetScenarioChange({event}){
  const {change,months,affectedLines}=event.result;
  if(!change||!Array.isArray(months))return null;
  return <section aria-label="Changed scenario amounts"><h4>{change.driver.replaceAll('_',' ')} · {(change.changeBps/100).toFixed(2)}%</h4>
    <p>Affected budget lines · {affectedLines.join(', ')||'None'}</p>
    <GroupTable title="Changed scenario amounts" rows={months} columns={[['month','Fiscal month'],['baselineCents','Baseline'],
      ['scenarioCents','Scenario amount'],['differenceCents','Change']]}/>
  </section>;
}
