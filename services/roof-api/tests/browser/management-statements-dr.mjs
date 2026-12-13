import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {setup} from './management-statements-team.mjs';
import {act,base,post,read} from './management-statements-driver.mjs';

export async function verify(harness){
  const {session,reviewer,action,data,head}=await setup(harness,seedManagement);
  let concurrent;
  await act(session,action,data,{status:409,beforeSubmit:async()=>{
    concurrent=await post(reviewer,action,{code:'COMMERCIAL',label:'Commercial production',reason:'Record commercial activity separately.'},head);
  }});
  const forms=await read(session,base+'/forms');
  const definition=forms.forms.find(f=>f.action===action);
  const form=session.page.getByRole('form',{name:definition.title+' entry'}),submit=form.getByRole('button',{name:definition.title,exact:true});
  const review=form.getByRole('button',{name:'Use reviewed statement edition',exact:true});await review.waitFor();
  assert.ok(await submit.isDisabled());assert.equal(await form.getByLabel('Name',{exact:true}).inputValue(),data.label);
  await review.click();
  const [response]=await Promise.all([session.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),submit.click()]);
  assert.equal(response.status(),201,await response.text());
  const event=(await response.json()).event,detail=await read(session,base+'/'+event.workbookId);
  assert.equal(detail.history.at(-2).sha256,concurrent.sha256);
  assert.deepEqual(detail.workbook.departments.map(r=>r.code),['COMMERCIAL',data.code]);
  return 'preserved a department entry during a concurrent commercial department change, required review of the newer edition and retained both departments after the save.';
}
