import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export const base='/v1/operating-budgets';
export const opening={title:'Texas roofing operating plan',startMonth:'2026-10',reason:'Build a twelve-month plan for the new company.'};
export const pin=e=>({id:e.workbookId,revision:e.revision,sha256:e.sha256});

export async function read(session,path=base,expected=200){
  const reply=await session.page.request.get(new URL(path,session.origin).href);
  assert.equal(reply.status(),expected,await reply.text());
  return reply.json();
}

export async function post(session,action,data,head=null,{key=randomUUID(),status=201}={}){
  const {csrfToken}=await read(session,'/auth/session');
  const reply=await session.page.request.post(new URL(base,session.origin).href,{
    headers:{'idempotency-key':key,'x-csrf-token':csrfToken,origin:session.origin},
    data:{action,data,...(head?{workbook:pin(head)}:{})}
  });
  assert.equal(reply.status(),status,await reply.text());
  const body=await reply.json();
  return status<300?body.event:body;
}

export async function choose(session,id){
  const {page}=session;
  const locator=page.getByRole('combobox',{name:'Budget workbooks',exact:true});
  await locator.selectOption(id);
  await page.getByRole('combobox',{name:'Budget action',exact:true}).waitFor();
}

export function usd(cents){
  const value=BigInt(cents),n=value<0n?-value:value;
  return (value<0n?'-':'')+(n/100n)+'.'+(n%100n).toString().padStart(2,'0');
}

export async function act(session,action,data,{status=201,fieldInput,clientError,beforeSubmit}={}){
  const {page}=session;
  const {forms}=await read(session,base+'/forms');
  const definition=forms.find(f=>f.action===action);
  assert.ok(definition,'Budget action must be offered to this operator: '+action);
  if(action==='create_budget')await page.getByRole('button',{name:'New budget',exact:true}).click();
  else await page.getByRole('combobox',{name:'Budget action',exact:true}).selectOption(action);
  const form=page.getByRole('form',{name:definition.title+' entry',exact:true});
  await form.waitFor();
  for(const key of Object.keys(data))assert.ok(definition.fields.some(f=>f.key===key),'Missing '+action+' field '+key);
  for(const field of definition.fields){
    const key=field.key;
    if(!Object.hasOwn(data,key))continue;
    const value=data[key];
    if(fieldInput&&await fieldInput(form,field,value))continue;
    if(value===null||value===undefined)continue;
    if(field.type==='groupSeal'){
      await form.getByRole('combobox',{name:'Reporting workbook',exact:true}).selectOption(value.id);
      await form.getByRole('combobox',{name:field.label,exact:true}).selectOption(value.sha256);
      continue;
    }
    if(field.type==='weights'){
      const inputs=form.getByRole('group',{name:'Monthly weights',exact:true}).getByRole('textbox');
      assert.equal(await inputs.count(),value.length);
      for(const [i,weight] of value.entries())await inputs.nth(i).fill(usd(weight));
      continue;
    }
    if(field.type==='allocationWeights'||field.type==='actualAllocations'){
      const unit=field.type==='allocationWeights'?'percent':'amount';
      for(const [i,row] of value.entries()){
        const name='Allocation '+(i+1)+' ';
        const branch=form.getByLabel(name+'branch',{exact:true});
        if(!await branch.count())await form.getByRole('button',{name:'Add allocation',exact:true}).click();
        if(row.branch)await branch.selectOption(row.branch);
        if(row.department)await form.getByLabel(name+'department',{exact:true}).selectOption(row.department);
        await form.getByLabel(name+unit,{exact:true}).fill(usd(row.weightBps??row.bps??row.amountCents));
      }
      continue;
    }
    const input=form.getByLabel(field.label,{exact:true});
    const kind=await input.evaluate(el=>el.tagName);
    if(kind==='SELECT'){
      let option=value;
      if(typeof value==='object'){
        const options=await input.locator('option').evaluateAll(items=>items.map(item=>item.value));
        option=[value.sha256,value.id,String(value.revision)].find(v=>options.includes(v));
        assert.ok(option,'Could not select referenced edition for '+field.label);
      }
      await input.selectOption(String(option));
    }else await input.fill(/Cents$/.test(key)?usd(value):String(value));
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
  const body=await reply.json();
  if(status<300){
    const {event}=body;
    assert.equal(event.action,action);
    const detail=await read(session,base+'/'+event.workbookId);
    assert.equal(detail.latest.sha256,event.sha256);
    return event;
  }
  return body;
}

export async function recordedScreen(session,event){
  const history=session.page.getByRole('region',{name:'Budget history',exact:true});
  await history.getByRole('combobox',{name:'Budget edition',exact:true}).selectOption(event.sha256);
  const result=history.getByRole('article',{name:'Budget edition result',exact:true});
  const disclosure=result.getByText('Supporting figures and assumptions',{exact:true});
  if(!await disclosure.locator('..').evaluate(el=>el.open))await disclosure.click();
  await result.getByText(event.sha256,{exact:true}).waitFor();
  return result;
}
