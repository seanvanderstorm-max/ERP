import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seedBudgetCase,seedBudgetThrough} from '../../dist/tests/helpers/fixture-budget-path.js';
import {writeBudget} from '../../dist/src/operating-budgets/service.js';
import {act,base,choose,pin,read,recordedScreen} from './operating-budgets-driver.mjs';

export async function openBudget(session,id){
  await session.page.getByRole('button',{name:'Refresh budgets',exact:true}).click();
  await choose(session,id);
  await session.page.getByRole('region',{name:'Budget history'}).waitFor();
}

export async function operators({login,db}){
  const admin=await login('planner'),reviewer=await login('controller');
  async function save(action,data,head=null,user='admin'){
    const session=user==='reviewer'?reviewer:admin;
    const result=await writeBudget(db.pool,session.ctx,{action,data,...(head?{workbook:pin(head)}:{})},randomUUID());
    assert.equal(result.replayed,false);
    return result.event;
  }
  return {admin,reviewer,ops:{save,branchId:admin.ctx.branchIds[0]},db,login};
}

export async function runCase(harness,action,verify){
  const team=await operators(harness);
  const setup=await seedBudgetCase(harness.phase,team.ops);
  const session=team[setup.actor];
  await openBudget(session,setup.head.workbookId);
  const event=await act(session,action,setup.sample);
  assert.equal(event.revision,setup.head.revision+1);
  const region=await recordedScreen(session,event);
  const detail=await read(session,base+'/'+event.workbookId);
  assert.equal(detail.history.at(-2).sha256,setup.head.sha256);
  return verify({...team,...setup,session,event,region,detail});
}

export {seedBudgetThrough};
