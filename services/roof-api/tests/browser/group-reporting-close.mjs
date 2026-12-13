import assert from 'node:assert/strict';
import {groupPin} from '../../dist/tests/helpers/group-reporting-fixture.js';
import {withGroups} from './group-reporting-seed.mjs';

export async function statements(f,s,through){
  const advance=async(action,data,actor='admin')=>s.group=await f.saveGroup(action,data,s.group,actor);
  s.trial=await advance('build_adjusted_group_trial',{reason:'Tie the source, elimination and reviewed group adjustment columns.'});
  assert.equal(s.trial.result.report.debitCents,'452500');assert.equal(s.trial.result.report.creditCents,'452500');
  if(through==='T')return;
  s.bs=await advance('prepare_group_balance_sheet',{trial:groupPin(s.trial),reason:'Build the balance sheet from the reviewed trial balance.'});
  if(through==='U')return;
  s.pl=await advance('prepare_group_income_statement',{trial:groupPin(s.trial),reason:'Prepare the income statement on the same trial edition.'});
  if(through==='V'||through==='W')return;
  s.ownership=await advance('assess_group_ownership',{trial:groupPin(s.trial),subsidiaryId:f.source.entityId,treatment:'no_book_investment',
    reason:'Controller verified that the source books carry no parent investment for this management grouping.'});
  s.draft=await advance('prepare_group_close',{trial:groupPin(s.trial),balanceSheet:groupPin(s.bs),incomeStatement:groupPin(s.pl),reason:'Assemble the complete independent management close.'});
  s.approval=await advance('review_group_close',{prepared:groupPin(s.draft),decision:'approve',reason:'Reviewed the consolidated statements and both authorized entities.'},'reviewer');
}
export const onStatements=(h,through,work)=>withGroups(h,'S',work,{prepare:async(f,s)=>{await statements(f,s,through);return {};}});
