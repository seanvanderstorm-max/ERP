import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createVerifiedCustomerSignature} from './amendment-signature-fixture.mjs';
import {separateProposal} from './amendment-customer-responses.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

const queuePath='/v1/customer-authority-queue';
async function openQueue(page){
  await button(page.getByRole('navigation',{name:'Main navigation'}),'Insurance claims').click();
  await button(page,'Customer authority queue').click();
  return page.getByRole('region',{name:'Customer authority queue',exact:true});
}
function queueResponse(page,predicate=()=>true){
  return page.waitForResponse(r=>{const u=new URL(r.url());return r.request().method()==='GET'&&u.pathname===queuePath&&predicate(u.searchParams);});
}
async function changeFilter(page,predicate,action){
  const [r]=await Promise.all([queueResponse(page,predicate),action()]);
  assert.equal(r.status(),200,await r.text());return r.json();
}
export async function verifyCustomerAuthorityQueue(page,fixture){
  const signed=await createVerifiedCustomerSignature(page,fixture),open=await separateProposal(page,fixture,signed);
  const origin=new URL(page.url()).origin,branchId=fixture.ctx.branchIds[0],search='Queue follow-up';
  const {csrfToken}=await (await page.request.get(origin+'/auth/session')).json();
  const ids=[];
  async function addDraft(n){
    const title=search+' '+String(n).padStart(2,'0');
    const r=await page.request.post(origin+signed.path,{headers:{origin,'x-csrf-token':csrfToken,'idempotency-key':randomUUID()},data:{
      baseRevision:signed.base.revision,baseSha256:signed.base.sha256,supplementId:signed.supplement.record.id,
      editionRevision:signed.supplement.saved.edition.revision,editionSha256:signed.supplement.saved.edition.sha256,
      title,description:'Synthetic branch queue pagination record.'
    }});
    assert.equal(r.status(),201,await r.text());ids.push((await r.json()).event.amendmentId);
  }
  for(let i=1;i<=26;i++)await addDraft(i);
  const [initial,queue]=await Promise.all([queueResponse(page,p=>p.get('status')==='open'),openQueue(page)]);
  assert.equal(initial.status(),200);assert.equal(await queue.getByRole('combobox',{name:'Authority queue branch',exact:true}).inputValue(),branchId);
  const input=queue.getByLabel('Search customer authority',{exact:true});
  const subset=await changeFilter(page,p=>p.get('search')===search,()=>input.fill(search));
  assert.equal(subset.items.length,25);assert.ok(subset.nextAfterId);
  const last=await changeFilter(page,p=>p.get('afterId')===subset.nextAfterId,()=>button(queue,'Next authority page').click());
  assert.equal(last.items.length,1);assert.equal(last.nextAfterId,null);
  assert.deepEqual(new Set([...subset.items,...last.items].map(r=>r.amendmentId)),new Set(ids));
  for(const row of [...subset.items,...last.items])assert.equal(row.nextAction,'price_draft');
  async function preview(count){
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===queuePath+'/export-preview'),
      button(queue,'Preview filtered authority export').click()]);
    assert.equal(r.status(),200,await r.text());const data=await r.json();assert.equal(data.count,count);return data;
  }
  const first=await preview(26);await addDraft(27);
  const post=()=>page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===queuePath+'/export');
  const [conflict]=await Promise.all([post(),button(queue,'Download reviewed authority export').click()]);
  assert.equal(conflict.status(),409);
  const updated=await preview(27);assert.notEqual(updated.sha256,first.sha256);
  const [file,res]=await Promise.all([page.waitForEvent('download'),post(),button(queue,'Download reviewed authority export').click()]);
  assert.equal(res.status(),200,await res.text());const chunks=[];
  for await(const c of await file.createReadStream())chunks.push(c);
  const bytes=Buffer.concat(chunks);assert.equal(createHash('sha256').update(bytes).digest('hex'),res.headers()['x-content-sha256']);
  const downloaded=JSON.parse(bytes.toString('utf8'));
  const records=downloaded.items??downloaded.report?.items;
  assert.ok(Array.isArray(records),'The reviewed JSON must contain the exported queue items.');
  assert.deepEqual(new Set(records.map(v=>v.amendmentId)),new Set(ids));assert.equal(records.length,27);
  await changeFilter(page,p=>!p.get('search'),()=>input.fill(''));
  const status=queue.getByRole('combobox',{name:'Authority queue status',exact:true});
  const closed=await changeFilter(page,p=>p.get('status')==='closed',()=>status.selectOption('closed'));
  assert.deepEqual(closed.items.map(i=>i.amendmentId),[signed.draft.amendmentId]);assert.equal(closed.items[0].nextAction,'none');
  await changeFilter(page,p=>p.get('status')==='open',()=>status.selectOption('open'));
  const awaiting=await changeFilter(page,p=>p.get('search')===open.title,()=>input.fill(open.title));
  assert.deepEqual(awaiting.items.map(i=>i.amendmentId),[open.draft.amendmentId]);assert.equal(awaiting.items[0].nextAction,'await_customer');
  await button(queue,'Open queued amendment '+open.title).click();
  const detail=page.getByRole('region',{name:'Customer amendment detail',exact:true});
  await detail.getByRole('heading',{name:open.title,exact:true}).waitFor();
  const reader={...fixture,ctx:{...fixture.ctx,grants:fixture.ctx.grants.filter(g=>g!=='contracts:export')}};
  await withClaimReviewer(page,reader,async reviewer=>{
    const [r,view]=await Promise.all([queueResponse(reviewer),openQueue(reviewer)]);
    const data=await r.json();assert.equal(data.canExport,false);assert.ok(data.items.length);
    assert.equal(await button(view,'Preview filtered authority export').count(),0);
    const denied=await reviewer.request.get(origin+queuePath+'/export-preview?'+new URLSearchParams({branchId,status:'open',search}));
    assert.equal(denied.status(),403);
  },'queue-reader-without-export');
  console.log('P7IF signed-in Chromium paged the branch authority queue, distinguished signed and pending jobs, opened the exact amendment, rejected a stale export, downloaded all 27 matching drafts across pages, and confirmed a reader without the export grant could still browse.');
}
