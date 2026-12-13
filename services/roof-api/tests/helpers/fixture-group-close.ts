import {groupSeed} from './fixture-group-reporting.js';
import {groupPin,groupReportingFixture} from './group-reporting-fixture.js';
import {type V} from '../../src/group-reporting/model.js';

export async function groupCloseCase(f:Awaited<ReturnType<typeof groupReportingFixture>>,through='T',title?:string){
  const fixture=title?{...f,saveGroup:((action,d,head,user)=>f.saveGroup(action,action==='create_group'?{...d,title}:d,head,user)) as typeof f.saveGroup}:f;
  const seed=await groupSeed(fixture,'S');
  const comment='Supported synthetic management reporting close.';
  let head=seed.group;
  const run=async(action:string,d:V,user='admin')=>head=await f.saveGroup(action,{reason:comment,...d},head,user);
  const trial=await run('build_adjusted_group_trial',{});
  const selected={trial:groupPin(trial)};
  const balanceSheet=through>='U'?await run('prepare_group_balance_sheet',selected):null;
  const incomeStatement=through>='V'?await run('prepare_group_income_statement',selected):null;
  const ownership=through>='X'?await run('assess_group_ownership',{...selected,subsidiaryId:f.source.entityId,treatment:'no_book_investment',
    reason:'Controllers reviewed the two books and found no parent investment recorded for this synthetic management report.'}):null;
  const prepared=through>='X'?await run('prepare_group_close',{...selected,balanceSheet:groupPin(balanceSheet!),incomeStatement:groupPin(incomeStatement!)}):null;
  const approval=through>='Y'?await run('review_group_close',{prepared:groupPin(prepared!),decision:'approve'},'reviewer'):null;
  return {seed,trial,balanceSheet,incomeStatement,ownership,prepared,approval,head,run};
}
