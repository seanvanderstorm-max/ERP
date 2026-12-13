import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';

const income=[['revenueCents','Revenue'],['costOfSalesCents','Cost of sales'],['grossProfitCents','Gross profit'],['expenseCents','Operating expenses'],['netIncomeCents','Net income']];
const balance=[['assetsCents','Total assets'],['liabilitiesCents','Total liabilities'],['equityBeforeEarningsCents','Equity before earnings'],['netIncomeCents','Net income'],['equityCents','Total equity']];
export default function StatementComparison({event}){
  const metrics=event.action==='compare_income'?income:event.action==='compare_balance_sheets'?balance:null;
  if(!metrics)return null;
  const report=event.result.statement;
  return <><div className="group-table" role="region" tabIndex={0} aria-label="Comparative statement totals">
    <table aria-label="Comparative statement totals"><thead><tr><th scope="col">Line</th><th scope="col">{report.periods.prior}</th>
      <th scope="col">{report.periods.current}</th><th scope="col">Change</th></tr></thead><tbody>
      {metrics.map(([key,title])=><tr key={key}><th scope="row">{title}</th><td>{showCents(report.prior[key])}</td><td>{showCents(report.current[key])}</td>
        <td>{showCents(BigInt(report.current[key])-BigInt(report.prior[key]))}</td></tr>)}</tbody></table></div>
    <GroupTable title="Account comparison detail" rows={report.rows} columns={[
      ['code','Account'],['label','Name'],['priorCents',report.periods.prior],['currentCents',report.periods.current],['changeCents','Change'],['status','Account status']]}/></>;
}
