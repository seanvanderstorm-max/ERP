import {proposalHash} from '../proposals/presentation.js';
import {balanceSheet} from './balance-sheet.js';
import {incomeStatement} from './income-statement.js';
import {currentTrial} from './report-trial.js';
import {reproduceTrial} from './group-lineage.js';
import {ownershipFor} from './ownership-basis.js';
import {conflict,corrupt,edition,historical,type Env,type V} from './model.js';

export async function closePacket(env:Env,data:V,current:boolean){
  const {event:trial,report}=current?await currentTrial(env,data.trial):await reproduceTrial(env,data.trial);
  const bs=historical(env,data.balanceSheet,'prepare_group_balance_sheet'),pl=historical(env,data.incomeStatement,'prepare_group_income_statement');
  if(bs.data.trial.sha256!==trial.sha256||pl.data.trial.sha256!==trial.sha256)
    return conflict('Select both statements prepared from the same adjusted trial balance.');
  const balance=balanceSheet(report),income=incomeStatement(report);
  if(proposalHash(balance)!==proposalHash(bs.result.statement)||proposalHash(income)!==proposalHash(pl.result.statement)
    ||balance.currentEarningsCents!==income.netIncomeCents||balance.differenceCents!=='0')return corrupt();
  const ownership=ownershipFor(env,report,data,current);
  const packet={title:report.title,currency:report.currency,groupId:report.groupId,periodStart:report.periodStart,periodEnd:report.periodEnd,ownership,
    trial:edition(trial),balanceSheet:edition(bs),incomeStatement:edition(pl),trialSha256:report.reportSha256,
    balanceSheetSha256:balance.statementSha256,incomeStatementSha256:income.statementSha256,assetsCents:balance.assetsCents,
    liabilitiesCents:balance.liabilitiesCents,equityCents:balance.equityCents,netIncomeCents:income.netIncomeCents,
    debitCents:report.debitCents,creditCents:report.creditCents,sourceEditions:report.sourceEditions,issues:report.issues};
  return {packet:{...packet,packetSha256:proposalHash(packet)},trial:report,balance,income};
}
export async function approvedClose(env:Env,value:V){
  const approval=historical(env,value,'review_group_close');
  if(approval.data.decision!=='approve')return conflict('Choose an independently approved close.');
  const prepared=historical(env,approval.data.prepared,'prepare_group_close');
  if(prepared.actor===approval.actor)return corrupt();
  const reports=await closePacket(env,prepared.data,false);
  if(reports.packet.ownership.some(o=>o.actor===approval.actor)||proposalHash(reports.packet)!==proposalHash(prepared.result.packet)||
    reports.packet.packetSha256!==approval.result.packetSha256)return corrupt();
  return {...reports,approval,prepared};
}
