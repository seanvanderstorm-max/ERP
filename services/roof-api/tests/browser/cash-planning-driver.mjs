import assert from 'node:assert/strict';

export const base='/v1/cash-forecasts';
export const pin=e=>({id:e.planId,revision:e.revision,sha256:e.sha256});
export const choice=(option,jobId)=>({option,jobId});
export async function read(session,path=base){
  const response=await session.page.request.get(new URL(path,session.origin).href);
  assert.equal(response.status(),200,await response.text());return response.json();
}

export function plusDays(day,n){return new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);}
export function openingDates(){
  const components=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const part=key=>components.find(p=>p.type===key).value;
  const today=part('year')+'-'+part('month')+'-'+part('day');
  const weekday=new Date(today+'T12:00:00Z').getUTCDay();
  const startOn=plusDays(today,-(weekday+6)%7);
  return {startOn,observedOn:plusDays(startOn,-1)};
}

export function money(cents){
  const value=BigInt(cents),absolute=value<0n?-value:value;
  return (value<0n?'-':'')+String(absolute/100n)+'.'+String(absolute%100n).padStart(2,'0');
}

export async function choosePlan({page},id){
  const selector=page.getByRole('combobox',{name:'Forecast plans',exact:true});
  await selector.selectOption(id);
  assert.equal(await selector.inputValue(),id);
}

export async function act(session,action,data,{status=201,extra}={}){
  const {page}=session;
  const catalog=await read(session,base+'/forms');
  const definition=(catalog.forms??catalog.items).find(d=>d.action===action);
  assert.ok(definition,'No authorized forecast form for '+action);
  if(action==='propose_opening')await page.getByRole('button',{name:'New forecast',exact:true}).click();
  else await page.getByRole('combobox',{name:'Forecast action',exact:true}).selectOption(action);
  const form=page.getByRole('form',{name:definition.title+' entry',exact:true});await form.waitFor();
  for(const [key,value] of Object.entries(data)){
    const f=definition.fields.find(field=>field.key===key);assert.ok(f,'No forecast control for '+key);
    if(key==='evidence'&&value===null)continue;
    if(extra&&await extra(form,f,value))continue;
    if(value&&typeof value==='object'&&Object.hasOwn(value,'option')){
      if(value.jobId)await form.getByRole('combobox',{name:'Source job',exact:true}).selectOption(value.jobId);
      await form.getByRole('combobox',{name:f.label,exact:true}).selectOption(value.option);
      continue;
    }
    if(key==='evidence'&&typeof value==='object'&&value.documentId){
      await form.getByRole('combobox',{name:'Supporting job',exact:true}).selectOption(value.jobId);
      await form.getByRole('combobox',{name:'Supporting document',exact:true}).selectOption(value.documentId);
      await form.getByRole('combobox',{name:'Document version',exact:true}).selectOption(value.versionId);
      continue;
    }
    const input=form.getByLabel(f.label,{exact:true});
    if(await input.evaluate(el=>el.tagName)==='SELECT')await input.selectOption(String(value));
    else await input.fill(f.type==='money'||f.type==='signed-money'||key.endsWith('Cents')?money(value):String(value));
  }
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),
    form.getByRole('button',{name:definition.title,exact:true}).click()]);
  assert.equal(response.status(),status,await response.text());const result=await response.json();
  if(status>=400)return result;
  assert.equal(result.event.action,action);return result.event;
}

export async function expectWeeks(session,id,startOn,openingCents,changes={}){
  const detail=await read(session,base+'/'+id),weeks=detail.plan.weeks;
  assert.equal(weeks.length,13);
  let cash=BigInt(openingCents);
  for(const [i,w] of weeks.entries()){
    const [incoming,outgoing]=changes[i+1]??['0','0'];
    assert.equal(w.startOn,plusDays(startOn,i*7));assert.equal(w.endOn,plusDays(startOn,i*7+6));
    assert.equal(w.openingCents,String(cash));assert.equal(w.inflowCents,String(incoming));assert.equal(w.outflowCents,String(outgoing));
    cash+=BigInt(incoming)-BigInt(outgoing);assert.equal(w.endingCents,String(cash));
  }
  const table=session.page.getByRole('table',{name:'13-week cash forecast',exact:true});await table.waitFor();
  assert.equal(await table.locator('tbody tr').count(),13);
  return detail;
}
