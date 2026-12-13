import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tenantAOtherEntity,tenantAWriter} from '../../dist/tests/helpers/principals.js';
import {withScope} from '../../dist/src/db/scope.js';

export const base='/v1/group-reporting';
export const period={title:'Texas Roofing March group close',periodStart:'2026-03-01',periodEnd:'2026-03-31',reason:'Review March results for wholly owned, directly controlled USD operations.'};
export const sourceScope=tenantAOtherEntity;
export const invitation={entityId:sourceScope.entityId,legalName:'Synthetic Second Entity',ownershipBps:'10000',reason:'Wholly owned US operations in the parent March reporting period.'};
export const pin=e=>({id:e.workbookId,revision:e.revision,sha256:e.sha256});
export async function get(session,path=base,expected=200){
  const reply=await session.page.request.get(new URL(path,session.origin).href);
  assert.equal(reply.status(),expected,await reply.text());return reply.json();
}
export async function post(session,action,data,head=null,{key=randomUUID(),status=201}={}){
  const {csrfToken}=await get(session,'/auth/session');
  const reply=await session.page.request.post(new URL(base,session.origin).href,{headers:{'idempotency-key':key,
    'x-csrf-token':csrfToken,origin:session.origin},data:{action,data,...(head?{workbook:pin(head)}:{})}});
  assert.equal(reply.status(),status,await reply.text());const body=await reply.json();
  return status<300?body.event:body;
}
export async function otherScope(db){
  const scope={...tenantAWriter,entityId:randomUUID(),branchIds:[randomUUID()]};
  await withScope(db.owner,scope,async c=>{
    await c.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4)',
      [scope.tenantId,scope.entityId,'UNRELATED','Synthetic unrelated company']);
    await c.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5)',
      [scope.tenantId,scope.entityId,scope.branchIds[0],'ISOLATED','Unaffiliated Texas branch']);
  });
  return scope;
}
export async function choose(session,id){
  const input=session.page.getByRole('combobox',{name:'Workbooks',exact:true});
  await input.selectOption(id);assert.equal(await input.inputValue(),id);
}
export async function openedEdition(session,event){
  const reg=session.page.getByRole('region',{name:'Reporting workbook',exact:true});
  const history=reg.locator('details').filter({has:reg.page().locator('summary',{hasText:/^Workbook history \(/})}).first();
  await history.waitFor();if(!await history.evaluate(el=>el.open))await history.locator(':scope > summary').click();
  const summary=history.locator('summary').filter({hasText:new RegExp('^Edition '+event.revision+' · '+event.action.replaceAll('_',' ')+'$')});
  await summary.waitFor();const entry=summary.locator('..');
  if(!await entry.evaluate(el=>el.open))await summary.click();
  await entry.getByText(event.sha256,{exact:true}).first().waitFor({state:'visible'});
  assert.ok((await entry.innerText()).includes(event.sha256));return entry;
}
export const option=value=>({option:String(value)});
export const editionOption=record=>({options:[record.sha256,record.id]});
export function currency(cents){
  const value=BigInt(cents),abs=value<0n?-value:value;
  return (value<0n?'-':'')+String(abs/100n)+'.'+String(abs%100n).padStart(2,'0');
}
export async function act(session,action,data,{status=201,channel='Group action',extra}={}){
  const {page}=session,definition=(await get(session,base+'/forms')).forms.find(f=>f.action===action);
  assert.ok(definition,'Missing group form '+action);
  if(action==='create_group')await page.getByRole('button',{name:'New group',exact:true}).click();
  else{
    if(channel==='Inbox action')await page.getByRole('button',{name:'Open inbox',exact:true}).click();
    await page.getByRole('combobox',{name:channel,exact:true}).selectOption(action);
  }
  const form=page.getByRole('form',{name:definition.title+' entry',exact:true});
  await form.waitFor();
  for(const [key,value] of Object.entries(data)){
    const field=definition.fields.find(f=>f.key===key);assert.ok(field,'Missing '+action+' field '+key);
    if(extra&&await extra(form,field,value))continue;
    if(key==='rows'&&Array.isArray(value)){
      const old=form.getByRole('button',{name:/^Remove account line [0-9]+$/});
      while(await old.count())await old.first().click();
      for(const [i,row] of value.entries()){
        const n=i+1;await form.getByRole('button',{name:'Add account line',exact:true}).click();
        const code=form.getByLabel('Account code '+n,{exact:true});
        if(await code.evaluate(el=>el.tagName)==='SELECT')await code.selectOption(row.code);else await code.fill(row.code);
        await form.getByLabel('Account name '+n,{exact:true}).fill(row.label);
        if(row.debitCents!=='0')await form.getByLabel('Debit USD '+n,{exact:true}).fill(currency(row.debitCents));
        if(row.creditCents!=='0')await form.getByLabel('Credit USD '+n,{exact:true}).fill(currency(row.creditCents));
      }
      continue;
    }
    if(field.type==='document'&&value?.documentId){
      await form.getByRole('combobox',{name:'Supporting job',exact:true}).selectOption(value.jobId);
      await form.getByRole('combobox',{name:'Supporting document',exact:true}).selectOption(value.documentId);
      await form.getByRole('combobox',{name:'Document version',exact:true}).selectOption(value.versionId);continue;
    }
    const control=form.getByLabel(field.label,{exact:true});
    if((await control.evaluate(el=>el.tagName))==='SELECT'){
      if(value?.options){
        await control.locator('option').nth(1).waitFor({state:'attached'});
        const available=await control.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value));
        const selected=value.options.find(k=>available.includes(k));
        assert.ok(selected,'Could not locate edition for '+field.label);await control.selectOption(selected);
      }else await control.selectOption(value?.option??String(value));
      continue;
    }
    await control.fill(key.endsWith('Cents')?currency(value):String(value));
  }
  const [reply]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),
    form.getByRole('button',{name:definition.title,exact:true}).click()]);
  assert.equal(reply.status(),status,await reply.text());const body=await reply.json();
  if(status>=400)return body;assert.equal(body.event.action,action);return body.event;
}
