import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export const base='/v1/management-statements';
export const pin=event=>({id:event.workbookId,revision:event.revision,sha256:event.sha256});

export async function read(session,path=base,status=200){
  const reply=await session.page.request.get(new URL(path,session.origin).href);
  assert.equal(reply.status(),status,await reply.text());
  return reply.json();
}

export async function post(session,action,data,head=null,status=201){
  const {csrfToken}=await read(session,'/auth/session');
  const reply=await session.page.request.post(new URL(base,session.origin).href,{
    headers:{'idempotency-key':randomUUID(),'x-csrf-token':csrfToken,origin:session.origin},
    data:{action,data,...head?{workbook:pin(head)}:{}}
  });
  assert.equal(reply.status(),status,await reply.text());
  const body=await reply.json();
  return status<300?body.event:body;
}

export async function openStatement(session,id){
  const {page}=session;
  await page.getByRole('button',{name:'Refresh statements',exact:true}).click();
  await page.getByRole('combobox',{name:'Management workbooks',exact:true}).selectOption(id);
  await page.getByRole('combobox',{name:'Statement edition',exact:true}).waitFor();
}

const decimal=cents=>{
  const value=BigInt(cents), n=value<0n?-value:value;
  return (value<0n?'-':'')+(n/100n)+'.'+(n%100n).toString().padStart(2,'0');
};

async function fillField(form,field,value){
  if(value==null)return;
  if(['managementAllocations','managementGrossRows','managementWeights'].includes(field.type)){
    const list=form.getByRole('group',{name:field.label,exact:true});
    for(const [index,item] of value.entries()){
      const n=index+1;
      if(index)await list.getByRole('button',{name:'Add row',exact:true}).click();
      const row=list.getByRole('group',{name:'Row '+n,exact:true});
      await row.getByLabel('Cost center '+n,{exact:true}).selectOption(item.center);
      if(field.type==='managementWeights')await row.getByLabel('Weight '+n,{exact:true}).fill(String(item.weight));
      else await row.getByLabel('Amount (USD) '+n,{exact:true}).fill(decimal(item.amountCents));
      if(field.type==='managementGrossRows')await row.getByLabel('Source reference '+n,{exact:true}).fill(item.reference);
    }
    return;
  }
  if(field.type==='groupSeal'){
    await form.getByRole('combobox',{name:'Reporting workbook',exact:true}).selectOption(value.id);
  }
  if(field.type==='budgetAttribution'){
    await form.getByRole('combobox',{name:'Budget workbook',exact:true}).selectOption(value.id);
  }
  const input=form.getByLabel(field.label,{exact:true});
  const info=await input.evaluate(el=>({tag:el.tagName,type:el.type}));
  if(info.tag==='SELECT'){
    let option=value;
    if(typeof value==='object'){
      const options=await input.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value));
      option=[value.sha256,value.id,String(value.revision)].find(v=>options.includes(v));
      assert.ok(option,'Referenced edition must be present for '+field.label);
    }
    await input.selectOption(String(option));
  }else if(info.type==='checkbox'){
    await input.setChecked(value);
  }else {
    await input.fill(['cents','signedCents'].includes(field.type)?decimal(value):String(value));
  }
}

export async function act(session,action,data,{status=201,beforeSubmit,fieldInput,clientError}={}){
  const {page}=session;
  const {forms}=await read(session,base+'/forms');
  const definition=forms.find(f=>f.action===action);
  assert.ok(definition,'Statement action must be offered to this operator: '+action);
  if(definition.scope==='new')await page.getByRole('button',{name:'New management statement',exact:true}).click();
  else await page.getByRole('combobox',{name:'Statement action',exact:true}).selectOption(action);
  const form=page.getByRole('form',{name:definition.title+' entry',exact:true});
  await form.waitFor();
  for(const key of Object.keys(data))assert.ok(definition.fields.some(f=>f.key===key),'Missing '+action+' field '+key);
  for(const field of definition.fields){
    if(!Object.hasOwn(data,field.key))continue;
    const value=data[field.key];
    if(fieldInput&&await fieldInput(form,field,value))continue;
    await fillField(form,field,value);
  }
  if(beforeSubmit)await beforeSubmit(form);
  if(clientError){
    await form.getByRole('button',{name:definition.title,exact:true}).click();
    await form.getByText(clientError,{exact:true}).waitFor();
    return;
  }
  const [reply]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),
    form.getByRole('button',{name:definition.title,exact:true}).click()
  ]);
  assert.equal(reply.status(),status,await reply.text());
  const body=await reply.json();if(status>=300)return body;
  const event=body.event;
  assert.equal(event.action,action);
  const detail=await read(session,base+'/'+event.workbookId);
  assert.equal(detail.latest.sha256,event.sha256);
  const picker=page.getByRole('combobox',{name:'Statement edition',exact:true});
  await picker.selectOption(event.sha256);
  return event;
}
