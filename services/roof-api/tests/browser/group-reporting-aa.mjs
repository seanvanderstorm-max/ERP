import assert from 'node:assert/strict';
import {act,base,choose,get,period} from './group-reporting-driver.mjs';
export async function verify({login}){
  const user=await login('group-controller');
  assert.deepEqual((await get(user)).items,[]);
  const created=await act(user,'create_group',period);
  assert.equal(created.revision,1);assert.equal(created.data.title,period.title);
  assert.equal(created.data.periodStart,period.periodStart);assert.equal(created.data.periodEnd,period.periodEnd);
  const detail=await get(user,base+'/'+created.workbookId);
  assert.equal(detail.history[0].sha256,created.sha256);
  assert.match(JSON.stringify(detail),/"USD"/);
  await user.page.reload();
  await user.page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Group reporting',exact:true}).click();
  await choose(user,created.workbookId);
  await user.page.getByRole('heading',{name:period.title,exact:true}).waitFor();
  const partial=await login('branch-reader',{branchIds:[user.ctx.branchIds[0]],open:false});
  const answer=await partial.page.request.get(new URL(base+'/'+created.workbookId,partial.origin).href);
  assert.equal(answer.status(),403);assert.ok(!(await answer.text()).includes(period.title));
  return 'created a March USD reporting close in the parent legal entity, reopened its saved edition and denied a reader restricted to a single branch.';
}
