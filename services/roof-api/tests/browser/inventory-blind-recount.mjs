import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

const label=(root,title)=>root.getByLabel(title,{exact:true});
const mainNav=page=>page.getByRole('navigation',{name:'Main navigation',exact:true});
const fieldLabels={'Company usable':'usable','Company damaged':'damaged','Company quarantined':'quarantined','Third-party stock':'thirdParty'};

function hasOriginalCount(payload){
  const forbidden=new Set(['stockId','sourceRevision','sourceSha256','expected','expectedQuantities','previousQuantities','quantities','usable','damaged','quarantined','thirdParty','physical','companyOwned']);
  return Object.entries(payload).some(([k,value])=>forbidden.has(k)||(value&&typeof value==='object'&&hasOriginalCount(value)));
}
async function myRecounts(page,expectedPath){
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===expectedPath),
    button(mainNav(page),'My recounts').click()
  ]);
  assert.equal(response.status(),200,await response.text());
  return response.json();
}
export async function verifyBlindRecount(office,worker,branch,{sku,stockId,assigneeId,cutoff}){
  const path='/v1/branches/'+branch+'/inventory-operations',mine=path+'/mine';
  await button(office,'Inventory operations').click();
  await office.getByRole('combobox',{name:/^Inventory action/}).selectOption({label:'Assign a blind recount'});
  const panel=office.getByRole('region',{name:'Inventory operations',exact:true});
  await panel.getByRole('combobox',{name:/^Stock count/}).selectOption(stockId);
  await office.getByRole('combobox',{name:/^Assigned counter/}).selectOption(assigneeId);
  await label(office,'Recount due').fill(cutoff);
  const saved=await savedCommand(office,path,()=>button(office,'Assign a blind recount').click());
  const own=await myRecounts(office,mine);
  assert.deepEqual(own.items,[],'The assigning operator must not see the assignee’s task in My recounts');
  const pending=await myRecounts(worker,mine);
  assert.equal(pending.items.length,1);
  const [task]=pending.items;
  assert.equal(task.id,saved.event.recordId);
  assert.equal(task.stock.itemCode,sku);
  assert.equal(task.dueDate,cutoff);
  assert.equal(task.observation,null);
  assert.equal(hasOriginalCount(task),false,'A blind task response must exclude source quantities and references');
  await button(worker,'Enter count').click();
  const observation={countDate:cutoff,sourceReference:'Blind north-rack sheet B-77',usable:'9',damaged:'1',quarantined:'0',thirdParty:'3'};
  const origin=new URL(office.url()).origin;
  const {csrfToken}=await (await office.request.get(origin+'/auth/session')).json();
  const forbidden=await office.request.post(origin+mine+'/'+task.id,{data:observation,headers:{origin,'x-csrf-token':csrfToken,'idempotency-key':randomUUID()}});
  assert.ok([403,404].includes(forbidden.status()),'Only the assigned counter may submit this task');
  await forbidden.dispose();
  await label(worker,'Count date').fill(observation.countDate);
  await label(worker,'Count sheet reference').fill(observation.sourceReference);
  for(const [title,key] of Object.entries(fieldLabels)){
    assert.equal(await label(worker,title).inputValue(),'','A worker must enter their own '+title+' observation');
    await label(worker,title).fill(observation[key]);
  }
  const submitted=await savedCommand(worker,mine+'/'+task.id,()=>button(worker,'Submit blind count').click());
  assert.equal(submitted.task.id,task.id);
  for(const [k,value] of Object.entries(observation)) assert.equal(submitted.task.observation[k],value);
  await button(worker,'View count').click();
  const shown=worker.getByRole('group',{name:'Submitted observation',exact:true});
  await shown.getByText(observation.sourceReference,{exact:false}).waitFor();
  assert.deepEqual(await shown.locator('dd').allTextContents(),['9 bundle','1 bundle','0 bundle','3 bundle']);
  return {taskId:task.id,operation:saved.event,observed:submitted.task.observation};
}

