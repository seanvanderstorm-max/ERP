import assert from 'node:assert/strict';
import {act,base,editionOption,get,invitation,period,post,sourceScope} from './group-reporting-driver.mjs';
export async function verify({login}){
  const parent=await login('group-controller');
  const group=await post(parent,'create_group',period);
  const sent=await post(parent,'invite_entity',invitation,group);
  const source=await login('source-controller',{scope:sourceScope});
  const incoming=(await get(source,base+'/inbox')).items.find(row=>row.fromWorkbookId===group.workbookId);
  assert.ok(incoming);
  const reason='Subsidiary accepts the March reporting relationship using the original invitation.';
  const [request,accepted]=await Promise.all([source.page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname===base),
    act(source,'accept_group_invitation',{invitation:editionOption(incoming),reason},{channel:'Inbox action'})]);
  assert.notEqual(accepted.workbookId,group.workbookId);assert.equal(accepted.entityId,source.ctx.entityId);
  assert.equal(accepted.data.invitation.sha256,incoming.sha256);
  const replay=await post(source,'accept_group_invitation',{invitation:{id:incoming.id,sha256:incoming.sha256},reason},null,
    {key:await request.headerValue('idempotency-key'),status:200});
  assert.equal(replay.sha256,accepted.sha256);
  const parentMessages=(await get(parent,base+'/inbox')).items.filter(r=>r.fromWorkbookId===accepted.workbookId);
  assert.equal(parentMessages.length,1);
  const sourceRecords=await get(source);assert.equal(sourceRecords.items.filter(r=>r.id===accepted.workbookId).length,1);
  const secret=await parent.page.request.get(new URL(base+'/'+accepted.workbookId,parent.origin).href);
  assert.ok([403,404].includes(secret.status()));
  assert.equal((await get(parent,base+'/'+group.workbookId)).history.at(-1).sha256,sent.sha256);
  return 'accepted an addressed invitation in the subsidiary with its own session, retained one acknowledgment and one subsidiary workbook, and kept the subsidiary book inaccessible to the parent.';
}
