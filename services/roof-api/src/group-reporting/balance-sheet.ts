import {proposalHash} from '../proposals/presentation.js';
import {corrupt,type V} from './model.js';

export function balanceSheet(trial:V){
  const assets:V[]=[],liabilities:V[]=[],equity:V[]=[];
  let totalAssets=0n,totalLiabilities=0n,totalEquityBeforeEarnings=0n,earnings=0n;
  for(const row of trial.rows){
    const debit=BigInt(row.netDebitCents),type=row.classification;
    if(['income','cost_of_sales','expense'].includes(type)){earnings-=debit;continue;}
    const amount=type==='asset'?debit:-debit;
    const line={code:row.code,label:row.label,classification:type,amountCents:String(amount)};
    if(type==='asset'){assets.push(line);totalAssets+=amount;}
    else if(type==='liability'){liabilities.push(line);totalLiabilities+=amount;}
    else if(type==='equity'){equity.push(line);totalEquityBeforeEarnings+=amount;}
    else return corrupt();
  }
  const totalEquity=totalEquityBeforeEarnings+earnings;
  const difference=totalAssets-totalLiabilities-totalEquity;
  if(difference!==0n)return corrupt();
  const statement={currency:'USD',periodEnd:trial.periodEnd,trialSha256:trial.reportSha256,assets,liabilities,equity,
    assetsCents:String(totalAssets),liabilitiesCents:String(totalLiabilities),equityBeforeEarningsCents:String(totalEquityBeforeEarnings),
    currentEarningsCents:String(earnings),equityCents:String(totalEquity),differenceCents:String(difference)};
  return {...statement,statementSha256:proposalHash(statement)};
}
