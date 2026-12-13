import {createHash} from 'node:crypto';
import {approvedClose} from './group-close.js';
import {type Env,type V} from './model.js';

function groupTextCell(value:string){
  const safe=/^[\s\u0000-\u001f\u007f]*[=+\-@＝＋－＠]/u.test(value)?"'"+value:value;
  return '"'+safe.replaceAll('"','""')+'"';
}
export async function groupCSV(env:Env,value:V){
  const {packet,trial,balance,income}=await approvedClose(env,value);
  const header='group_name,period_start,period_end,currency,statement,row_type,account_code,label,debit_cents,credit_cents,amount_cents,approved_packet_sha256';
  const rows:string[]=[];
  function row(statement:string,type:string,code:string,label:string,debit='',credit='',amount=''){
    rows.push([groupTextCell(packet.title),packet.periodStart,packet.periodEnd,'USD',statement,type,groupTextCell(code),groupTextCell(label),debit,credit,amount,packet.packetSha256].join(','));
  }
  for(const account of trial.rows)row('trial_balance','account',account.code,account.label,account.debitCents,account.creditCents);
  row('trial_balance','total','','Total adjusted balances',trial.debitCents,trial.creditCents);
  for(const account of [...balance.assets,...balance.liabilities,...balance.equity])row('balance_sheet',account.classification,account.code,account.label,'','',account.amountCents);
  for(const [label,amount] of [['Total assets',balance.assetsCents],['Total liabilities',balance.liabilitiesCents],
    ['Current earnings',balance.currentEarningsCents],['Total equity including current earnings',balance.equityCents],['Equation difference',balance.differenceCents]])
    row('balance_sheet','summary','',label!,'','',amount);
  for(const account of [...income.income,...income.costOfSales,...income.expenses])row('income_statement',account.classification,account.code,account.label,'','',account.amountCents);
  for(const [label,amount] of [['Total revenue',income.revenueCents],['Cost of sales',income.costOfSalesCents],['Gross profit',income.grossProfitCents],
    ['Operating expenses',income.operatingExpenseCents],['Net income',income.netIncomeCents]])
    row('income_statement','summary','',label!,'','',amount);
  const bytes=[header,...rows,''].join('\r\n');
  return {bytes,csvSha256:createHash('sha256').update(bytes,'utf8').digest('hex'),packetSha256:packet.packetSha256,
    filename:'roofus-group-report-'+packet.periodStart+'-'+packet.periodEnd+'.csv',rowCount:rows.length};
}
