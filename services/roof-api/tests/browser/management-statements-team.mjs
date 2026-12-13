import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeManagement} from '../../dist/src/management-statements/service.js';
import {act,base,openStatement,pin,read} from './management-statements-driver.mjs';

export async function setup(harness,seed){
  const admin=await harness.login('preparer'),reviewer=await harness.login('controller');
  const actors={admin,reviewer};
  const f={...harness.db,admin:admin.ctx,reviewer:reviewer.ctx,users:{admin:admin.ctx,reviewer:reviewer.ctx},
    saveManagement:async(action,data,head,user='admin')=>{
      const result=await writeManagement(harness.db.pool,actors[user].ctx,{action,data,...head?{workbook:pin(head)}:{}},randomUUID());
      assert.equal(result.replayed,false);return result.event;
    }};
  const sample=await seed(f,harness.phase);
  const session=actors[sample.actor??'admin'];
  await openStatement(session,sample.head.workbookId);
  return {admin,reviewer,session,f,...sample};
}

export async function exercise(harness,seed,check,before){
  const state=await setup(harness,seed);
  if(before)await before(state);
  const {session,head,action,data}=state;
  const event=await act(session,action,data);
  assert.equal(event.revision,head.revision+1);
  const article=session.page.getByRole('article',{name:'Statement edition result'});
  await article.getByText(event.data.reason,{exact:true}).first().waitFor();
  await article.getByText('Source edition and inputs',{exact:true}).click();
  await article.getByText(event.sha256,{exact:true}).waitFor();
  const detail=await read(session,base+'/'+head.workbookId);
  assert.equal(detail.history.at(-2).sha256,head.sha256);
  return check({...harness,...state,event,result:event.result,detail,article});
}
