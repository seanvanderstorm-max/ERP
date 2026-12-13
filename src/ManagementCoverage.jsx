import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {incomeColumns} from './ManagementIncomeRows.jsx';

const statuses={zero_without_gross_evidence:'Zero net · gross activity unverified',unassigned:'Unassigned',partial:'Partly attributed',supported:'Supported'};
export default function ManagementCoverage({coverage}){
  const {totals,rows,incompleteAccounts}=coverage;
  return <section><h4>Attribution coverage</h4>
    <p>{incompleteAccounts===0?'Every company account is accounted for.':incompleteAccounts+' account'+(incompleteAccounts===1?' needs':'s need')+' additional evidence or attribution.'}</p>
    <GroupTable title="Coverage totals" rows={[{label:'Company',...totals.company},{label:'Assigned',...totals.allocated},{label:'Unassigned',...totals.unassigned}]} columns={[[ 'label','Scope'],...incomeColumns]}/>
    <GroupTable title="Attribution by account" rows={rows.map(r=>({...r,state:statuses[r.coverage]??r.coverage}))} columns={[
      ['account','Account'],['label','Name'],['companyCents','Company'],['allocatedCents','Assigned'],['unassignedCents','Unassigned'],['state','Evidence']]}/></section>;
}
