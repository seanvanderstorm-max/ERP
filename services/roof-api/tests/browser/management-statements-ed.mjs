import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {createBudgetActualSeal} from '../../dist/tests/helpers/fixture-budget-seal.js';
import {exercise} from './management-statements-team.mjs';
import {act,openStatement,pin} from './management-statements-driver.mjs';
import {checkUnit} from './management-statements-check-unit.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,action,result,f,article})=>{
    const {groups}=result.statement;
    assert.equal(result.statement.dimension,'branch');assert.equal(groups.find(g=>g.key===null).totals.netIncomeCents,'11000');
    assert.equal(groups.find(g=>g.key===f.admin.branchIds[0]).totals.netIncomeCents,'5000');
    const reason='Review the two roofing branches against one company close.',period='2026-01';
    const close=await createBudgetActualSeal(f,f.admin,f.reviewer,{month:period,balances:[
      {code:'1000',label:'Cash',classification:'asset',debitCents:'10001',creditCents:'0'},
      {code:'4000',label:'Branch revenue',classification:'income',debitCents:'0',creditCents:'10001'}
    ]});
    let head=null;
    async function save(command,values,user='admin'){
      return head=await f.saveManagement(command,{...values,reason},head,user);
    }
    await save('open_management_month',{title:'North Texas branch income split',month:period});
    await save('attach_management_close',{seal:close.groupPin});
    for(const [idx,center] of ['NORTH','SOUTH'].entries()){
      const branchId=f.admin.branchIds[idx];
      await save('include_management_branch',{branchId});
      await save('register_cost_center',{code:center,label:center+' roofing branch',branchId});
    }
    await save('inspect_management_chart',{});
    await save('assign_direct_costs',{account:'4000',allocations:[{center:'NORTH',amountCents:'3001'},{center:'SOUTH',amountCents:'7000'}],reference:'Branch invoice register'});
    const submitted=await save('submit_management_basis',{});
    const approved=await save('review_management_basis',{submission:pin(submitted),decision:'approve'},'reviewer');
    await openStatement(session,head.workbookId);
    const both=await act(session,action,{approval:pin(approved),reason});
    const amounts=new Map(both.result.statement.groups.map(g=>[g.key,g.totals.netIncomeCents]));
    assert.equal(amounts.get(f.admin.branchIds[0]),'3001');assert.equal(amounts.get(f.admin.branchIds[1]),'7000');
    assert.equal(both.result.statement.company.netIncomeCents,'10001');
    await checkUnit(article,'Branch',f.admin.branchIds[0],'4000',['$30.01']);
    await checkUnit(article,'Branch',f.admin.branchIds[1],'4000',['$70.00']);
    return 'kept unassigned earnings visible, then demonstrated two actual branches reporting $30.01 and $70 from a separate $100.01 company close without requiring a budget.';
  });
}
