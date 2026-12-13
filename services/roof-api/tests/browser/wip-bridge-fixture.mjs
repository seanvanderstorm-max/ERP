import assert from 'node:assert/strict';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function readOnClick(page,path,control){
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),control.click()]);
  assert.equal(r.status(),200,await r.text());return r.json();
}
export async function openAndSavePriceBridge(page,fixture,setup){
  const panel=setup.panel.getByRole('region',{name:'Approved price bridge',exact:true});
  const path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/price-bridges/'+setup.assignment.cutoff;
  const {preview}=await readOnClick(page,path,button(panel,'Open approved price bridge'));
  const {event}=await savedCommand(page,path,()=>button(panel,'Save approved price bridge').click());
  await panel.getByRole('region',{name:'Saved price bridge edition '+event.revision,exact:true}).waitFor();
  return {panel,path,preview,event};
}
