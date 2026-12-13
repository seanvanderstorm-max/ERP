import assert from 'node:assert/strict';
import {act,base,choose,get,invitation,otherScope,period,post,sourceScope} from './group-reporting-driver.mjs';
export async function verify({db,login}){
  const parent=await login('parent-controller'),group=await post(parent,'create_group',period);
  await parent.page.reload();
  await parent.page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Group reporting',exact:true}).click();
  await choose(parent,group.workbookId);
  const sent=await act(parent,'invite_entity',invitation);assert.equal(sent.data.entityId,sourceScope.entityId);
  const target=await login('subsidiary-controller',{scope:sourceScope}),inbox=await get(target,base+'/inbox');
  assert.equal(inbox.items.length,1);assert.equal(inbox.items[0].fromEntityId,parent.ctx.entityId);
  assert.equal(inbox.items[0].fromWorkbookId,group.workbookId);
  const isolated=await login('unrelated-controller',{scope:await otherScope(db)});
  assert.deepEqual((await get(isolated,base+'/inbox')).items,[]);
  const response=await isolated.page.request.get(new URL(base+'/'+group.workbookId,isolated.origin).href);
  assert.ok([403,404].includes(response.status()));assert.ok(!(await response.text()).includes(period.title));
  return 'addressed a wholly owned subsidiary and saw the invitation in that entity’s signed-in inbox. A third company in the same tenant could neither discover it nor open the parent group.';
}
