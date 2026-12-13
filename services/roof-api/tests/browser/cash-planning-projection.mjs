import assert from 'node:assert/strict';
import {base,money,read} from './cash-planning-driver.mjs';

export async function native(session,kind,jobId,id){
  const query=new URLSearchParams({kind});if(jobId)query.set('jobId',jobId);
  const source=(await read(session,base+'/sources?'+query)).items.find(row=>row.id===id);
  assert.ok(source,'The authenticated '+kind+' source is missing: '+id);return source;
}

export async function checkedRow(session,week,opening,inflow,outflow,closing){
  const table=session.page.getByRole('table',{name:'13-week cash forecast',exact:true});
  const row=table.locator('tbody tr').nth(week-1);await row.waitFor();
  for(const [column,cents] of [opening,inflow,outflow,closing].entries()){
    const actual=(await row.locator('td').nth(column+1).innerText()).replace(/[$,\s]/g,'').replace(/^\((.*)\)$/,'-$1').replace('−','-');
    assert.equal(actual,money(cents),'Displayed dollar value in week '+week+', amount '+column);
  }
}
