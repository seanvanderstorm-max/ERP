import React,{useState} from 'react';
import {GroupTable} from './GroupTables.jsx';
import {incomeColumns} from './ManagementIncomeRows.jsx';
import LazyDetails from './LazyDetails.mjs';
import ManagementCoverage from './ManagementCoverage.jsx';

const word={branch:'Branch',department:'Department',center:'Cost center',cost_center:'Cost center'};
const identity=g=>g.key==null?'@unassigned':String(g.key);
export default function OperatingUnitIncome({dimension,groups,company,coverage,adjusted=false}){
  const [selected,select]=useState(''),label=word[dimension]??dimension;
  const rows=groups.map(g=>({key:identity(g),label:g.label??g.name??'Unassigned',...g.totals}));
  const unit=groups.find(g=>identity(g)===selected);
  const accounts=unit?(unit.accounts??unit.rows??[]):[];
  return <section aria-label={label+' profit and loss'}>
    <h4>{adjusted?'Adjusted ':''}{label} profit and loss</h4>
    {coverage?.incompleteAccounts>0&&<><p>{coverage.incompleteAccounts} account{coverage.incompleteAccounts===1?' has':'s have'} incomplete attribution.</p>
      <LazyDetails summary="Review unassigned balances and evidence">{()=><ManagementCoverage coverage={coverage}/>}</LazyDetails></>}
    <GroupTable title={label+' income totals'} rows={[...rows,{key:'@company',label:'Company total',...company}]} columns={[[ 'label',label],...incomeColumns]}/>
    <label>Accounts for {label.toLowerCase()}<select value={selected} onChange={e=>select(e.target.value)}><option value="">Choose a reporting unit</option>
      {rows.map(r=><option key={r.key} value={r.key}>{r.label}</option>)}</select></label>
    {unit&&<GroupTable title={label+' account detail'} rows={accounts.map(a=>({...a,account:a.account??a.code}))} columns={[
      ['account','Account'],['label','Name'],['classification','Class'],...(adjusted?[['originalCents','Original'],['adjustmentCents','Adjustment']]:[]),['amountCents',adjusted?'Adjusted amount':'Amount']]}/>}
  </section>;
}
