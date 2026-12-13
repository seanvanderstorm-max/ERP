import React from 'react';
import {availableOverviewWorkspaces} from './lib/workspace-overview.mjs';

export default function FreshStartFinance({ctx,navigate}){
  if(!availableOverviewWorkspaces(ctx.grants).some(item=>item.page==='Financial foundation'))return null;
  return <details className="card padded" aria-label="Fresh-start finance setup">
    <summary><strong>Start fresh in RoofUs</strong></summary>
    <p>Choose a starting date. You can keep your first cash forecast and prepare company reports here. QuickBooks and imports are optional.</p>
    <h3>Start the cash forecast</h3><p>Group reporting can reconcile each opening bank account, including deposits in transit and outstanding checks.</p>
    <p>Choose <strong>New forecast</strong>. Enter the cash account and its Sunday closing balance for the following Monday. Use a bank statement for an existing balance, including an overdraft. A genuinely new company with zero cash can sign a zero declaration. A second person approves the opening.</p>
    <p>Before uploading company documents, <a href="#overview-readiness-title">check document and pilot readiness</a>.</p>
    <button type="button" className="button secondary" onClick={()=>navigate('Cash forecast')}>Open cash forecast</button>
    <h3>Set the operating budget</h3>
    <p>Choose the first fiscal month and enter your sales, materials, labor and overhead assumptions. You can start with a blank budget and compare it with a sealed company report when actual results become available.</p>
    <button type="button" className="button secondary" onClick={()=>navigate('Operating budgets')}>Open operating budgets</button>
    <h3>Prepare the first company report</h3><p>Use the opening receivables control to tie outstanding invoices and credits to a certified balance or signed zero declaration. The opening payables control ties outstanding supplier bills and vendor credits to the same certified period.</p>
    <p>A single company can report on its own. Choose a reporting period and declare a genuine zero opening or enter a balanced worksheet supported by company records. Include outstanding invoices, bills and other balances that already exist. A second person reviews the figures.</p>
    <button type="button" className="button secondary" onClick={()=>navigate('Group reporting')}>Open group reporting</button>
    <h3>Compare two closed months</h3><p>Select two consecutive, sealed reporting periods to track changes in income, cash and equity.</p>
    <button type="button" className="button secondary" onClick={()=>navigate('Comparative statements')}>Open comparative statements</button>
    <h3>Review operating-unit results</h3><p>Use a sealed monthly close to compare results by branch, department or cost center.</p>
    <button type="button" className="button secondary" onClick={()=>navigate('Management statements')}>Open management statements</button>
    <p>After the first week, compare the approved forecast with actual receipts, payments and closing cash from the bank. Your controller can use that evidence to decide when to rely on the forecast.</p>
  </details>;
}
