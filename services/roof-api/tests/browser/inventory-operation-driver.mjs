import assert from 'node:assert/strict';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export function operationPin(event){return {recordId:event.recordId,revision:event.revision,sha256:event.sha256};}

export async function enterInventoryOperations(page,branch){
  const base='/v1/branches/'+branch+'/inventory-operations';
  const nav=page.getByRole('navigation',{name:'Main navigation',exact:true});
  await button(nav,'Jobs').click();
  await button(page.getByLabel('Job work queues',{exact:true}),'Physical stock counts').click();
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===base+'/forms'),
    button(page,'Inventory operations').click()
  ]);
  assert.equal(response.status(),200,await response.text());
  const definitions=(await response.json()).forms;
  return {page,base,definitions,panel:page.getByRole('region',{name:'Inventory operations',exact:true})};
}

export async function submitOperation(session,action,values,expectedStatus=201){
  const {page,panel,base,definitions}=session;
  const definition=definitions.find(f=>f.action===action);
  assert.ok(definition,'Missing inventory form '+action);
  await panel.getByRole('combobox',{name:'Inventory action',exact:true}).selectOption(action);
  const form=panel.getByRole('form',{name:definition.title+' entry',exact:true});
  await form.waitFor();
  for(const [key,value] of Object.entries(values)){
    const field=definition.fields.find(f=>f.key===key);
    assert.ok(field,'Missing '+action+' input '+key);
    if(field.type==='asset_document'){
      await form.getByRole('combobox',{name:'Choose file for '+field.label,exact:true}).selectOption(value.documentId);
      await form.getByRole('combobox',{name:field.label,exact:true}).selectOption(value.versionId);
      continue;
    }
    if(field.type==='section_agreement'||field.type==='section_visit'){
      await form.getByRole('combobox',{name:field.label,exact:true}).selectOption(value.eventId);
      continue;
    }
    if(field.type==='cash_allocation'){
      await form.getByRole('combobox',{name:'Customer receipt application',exact:true}).selectOption(value.id);
      await form.getByRole('combobox',{name:field.label,exact:true}).selectOption(value.invoiceId);
      continue;
    }
    if(['service_profit_ticket','service_cost','equipment_cost_line'].includes(field.type)){
      const option=field.type==='service_cost'?(value?.id??'none'):value.id??value.recordId;
      await form.getByRole('combobox',{name:field.label,exact:true}).selectOption(option);
      continue;
    }
    if(field.type==='weighted-receipts'){
      const rows=form.getByRole('combobox',{name:/^Provisional receipt \d+$/});
      while(await rows.count()>value.length)await button(form,'Remove receipt '+await rows.count()).click();
      for(const [index,row] of value.entries()){
        const n=index+1;
        if(await rows.count()<n)await button(form,'Add receipt line').click();
        await form.getByRole('combobox',{name:'Provisional receipt '+n,exact:true}).selectOption(row.receipt.recordId);
        await form.getByLabel('Allocation weight '+n,{exact:true}).fill(String(row.weight));
      }
      continue;
    }
    if(typeof value==='object'&&value?.lineKey&&value.recordId){
      await form.getByRole('combobox',{name:field.label+' document',exact:true}).selectOption(value.recordId);
      const valueForLine=value.allocationId?JSON.stringify([value.allocationId,value.lineKey]):value.lineKey;
      await form.getByRole('combobox',{name:field.label,exact:true}).selectOption(valueForLine);
      continue;
    }
    if(field.type==='operation'&&value&&typeof value==='object'){
      if(field.referenceActions?.length>1)await form.getByRole('combobox',{name:field.label+' source type',exact:true}).selectOption(value.operation);
      if(field.referenceStatuses?.length>1)await form.getByRole('combobox',{name:field.label+' source status',exact:true}).selectOption(value.status);
    }
    const control=field.type==='textarea'?form.getByRole('textbox',{name:new RegExp('^'+field.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))}):form.getByLabel(field.label,{exact:true});
    const tag=await control.evaluate(el=>el.tagName);
    if(tag==='SELECT'){
      const selected=field.type==='equipment_interval'?value.sha256:typeof value==='object'?value.recordId??value.stockId??value.id:value;
      await control.selectOption(String(selected));
    }else{
      await control.fill(String(value));
    }
  }
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),
    button(form,definition.title).click()
  ]);
  assert.equal(response.status(),expectedStatus,await response.text());
  const result=await response.json();
  if(expectedStatus!==201){await form.getByRole('alert').waitFor();return result;}
  assert.equal(result.event.action,action);
  assert.equal(result.event.financialEffect,'none');
  await panel.getByRole('group',{name:'Saved operation result',exact:true}).waitFor();
  return result.event;
}

export async function checkOperationResult(session,event,expected,visible){
  for(const [key,value] of Object.entries(expected)) assert.deepEqual(event.result[key],value,key);
  const receipt=await session.page.request.get(new URL(session.base+'/'+event.recordId,session.page.url()).href);
  assert.equal(receipt.status(),200,await receipt.text());
  const persisted=(await receipt.json()).latest;
  assert.deepEqual(persisted,event);
  const output=session.panel.getByRole('group',{name:'Saved operation result',exact:true});
  for(const text of visible) await output.getByText(text,{exact:true}).first().waitFor();
}
