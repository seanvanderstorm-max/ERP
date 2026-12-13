import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {setup} from './comparative-statements-team.mjs';
import {act,base,post,read} from './comparative-statements-driver.mjs';

export async function verify(harness){
  const {session,reviewer,head,action,data}=await setup(harness,seedComparison);
  await post(session,action,{...data,amountCents:'0',basisPoints:0},head,409);
  let concurrent;
  await act(session,action,data,{status:409,beforeSubmit:async()=>{
    concurrent=await post(reviewer,action,{...data,amountCents:'1200',basisPoints:100,reason:'Review a $12 or one-percent material change.'},head);
  }});
  const forms=await read(session,base+'/forms');
  const definition=forms.forms.find(f=>f.action===action);
  const form=session.page.getByRole('form',{name:definition.title+' entry'});
  const review=form.getByRole('button',{name:'Use reviewed comparison edition',exact:true});
  await review.waitFor();
  const submit=form.getByRole('button',{name:definition.title,exact:true});
  assert.ok(await submit.isDisabled());
  assert.equal(await form.getByLabel(definition.fields.find(f=>f.key==='amountCents').label,{exact:true}).inputValue(),'320.00');
  await review.click();
  const [response]=await Promise.all([
    session.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),submit.click()
  ]);
  assert.equal(response.status(),201,await response.text());
  const {event}=await response.json(),detail=await read(session,base+'/'+event.workbookId);
  assert.deepEqual(detail.workbook.threshold,{amountCents:'32000',basisPoints:0});
  assert.equal(detail.history.at(-2).sha256,concurrent.sha256);
  await session.page.getByRole('combobox',{name:'Comparison edition'}).selectOption(event.sha256);
  return 'refused two zero thresholds, retained the preparer’s $320 while a colleague saved $12 or 1%, and recorded both editions after the preparer reviewed the conflict.';
}
