import assert from 'node:assert/strict';
import {act,base,post,recordedScreen} from './operating-budgets-driver.mjs';
import {checkRecorded,department,intake} from './operating-budgets-intake.mjs';

export async function verify(harness){
  const {planner,head}=await intake(harness);
  await planner.page.setViewportSize({width:390,height:844});
  const other=await harness.login('second-planner',{open:false});
  let concurrent;
  await act(planner,'define_department',department,{status:409,beforeSubmit:async()=>{
    concurrent=await post(other,'define_department',{code:'COM',label:'Commercial production',reason:'Add the second work division.'},head);
  }});
  const form=planner.page.getByRole('form',{name:'Define a reporting department entry'});
  const submit=form.getByRole('button',{name:'Define a reporting department',exact:true});
  const reviewed=form.getByRole('button',{name:'Use reviewed budget edition',exact:true});
  await reviewed.waitFor();
  assert.equal(await submit.isDisabled(),true);
  assert.equal(await form.getByLabel('Code',{exact:true}).inputValue(),department.code);
  assert.equal(await form.getByLabel('Name',{exact:true}).inputValue(),department.label);
  await reviewed.click();
  const [reply]=await Promise.all([planner.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),submit.click()]);
  assert.equal(reply.status(),201,await reply.text());
  const {event}=await reply.json();
  assert.equal(event.data.code,'RES');
  assert.equal(event.data.label,'Residential work');
  await checkRecorded(planner,event,concurrent);await recordedScreen(planner,event);
  return 'retained the residential budget department and its wording through a concurrent commercial department change, then committed both distinct records after explicit review on a phone-width screen.';
}
