import assert from 'node:assert/strict';
import {act,base,choose,opening,post,read} from './operating-budgets-driver.mjs';

export const account={code:'4000',label:'Roof replacement revenue',classification:'income',reason:'Plan customer revenue in the income section.'};
export const department={code:'RES',label:'Residential work',reason:'Track the residential department separately from commercial.'};
export const annual={line:'REROOF',label:'Reroof sales budget',account:'4000',annualCents:'1200001',reason:'Budget twelve thousand dollars and one cent in annual reroof sales.'};
export const seasonal={code:'WEATHER',label:'Texas weather season',weights:[500,500,500,500,1000,1000,1500,1500,1000,1000,500,500],
  reason:'Allocate more work to the high-production season.'};

export async function intake({login},actions=[]){
  const planner=await login('planner');
  let head=await post(planner,'create_budget',opening);
  const entries={};
  for(const [action,data] of actions){
    head=await post(planner,action,data,head);
    entries[action]=head;
  }
  // The browser opened before the workpaper was created by the fixture.
  await planner.page.reload();
  const nav=planner.page.getByRole('navigation',{name:'Main navigation'});
  await nav.getByRole('button',{name:'Operating budgets',exact:true}).click();
  await choose(planner,head.workbookId);
  return {planner,head,entries};
}

export async function checkRecorded(planner,event,previous){
  const resp=await read(planner,base+'/'+event.workbookId);
  assert.equal(event.revision,previous.revision+1);
  assert.equal(resp.history.at(-2).sha256,previous.sha256);
  assert.equal(resp.history.at(-1).sha256,event.sha256);
  await planner.page.getByRole('heading',{name:opening.title,exact:true}).waitFor();
}
