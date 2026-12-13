import assert from 'node:assert/strict';
import {assignWipScope} from './wip-obligation-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPerformanceObligations(page,fixture){
  const state=await assignWipScope(page,fixture,{partial:true}),panel=state.obligations,path=state.obligationPath;
  const missed=panel.getByRole('region',{name:'Unassigned work components',exact:true});
  await missed.getByText(/FLASH/).first().waitFor();
  await button(panel,'Edit performance obligations').click();
  await button(panel,'Add performance obligation').click();
  await panel.getByLabel('Obligation code 2',{exact:true}).fill('FLASHING');
  await panel.getByLabel('Obligation title 2',{exact:true}).fill('Flashing installation');
  await panel.getByRole('textbox',{name:'Promised work 2',exact:true}).fill('Install the specified flashing under section 2b.');
  await panel.getByRole('checkbox',{name:'Assign FLASH to obligation 2',exact:true}).check();
  await panel.getByLabel('Obligation revision reason',{exact:true}).fill('Assigned the remaining flashing component to a separate obligation.');
  const {event:complete}=await savedCommand(page,path,()=>button(panel,'Save performance obligations').click());
  assert.equal(complete.previousSha256,state.assignment.sha256);
  await button(state.facts,'Edit contract facts').click();
  const work=state.facts.getByRole('group',{name:'Work clauses',exact:true});
  await work.getByLabel('Clause location 2',{exact:true}).fill('Section 2b, detail F');
  await state.facts.getByLabel('Contract facts revision reason',{exact:true}).fill('Added the signed flashing detail locator.');
  await savedCommand(page,state.path,()=>button(state.facts,'Save contract facts').click());
  const action=panel.getByRole('button',{name:/^(Open|Refresh) performance obligations$/});
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),action.click()]);
  const report=await response.json();assert.equal(report.sourceCurrent,false);
  assert.equal(report.currentObligations.length,0);assert.deepEqual(report.unassigned.map(p=>p.code).sort(),['FLASH','ROOF']);
  await panel.getByRole('button',{name:/^(View|Browse) (performance )?obligation history$/i}).click();
  const [prior]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path+'/revisions/1'),
    button(panel,'Open obligation revision 1').click()]);
  assert.equal((await prior.json()).event.sha256,state.assignment.sha256);
  await panel.getByRole('button',{name:'Open assigned source clauses',exact:true}).last().click();
  await panel.getByText('Remove existing roof and install a replacement roofing system.',{exact:false}).last().waitFor();
  console.log('P7JO signed-in Chromium identified unassigned flashing, mapped roof and flashing to separate obligations, then recovered the original signed work after a later citation revision made both current assignments require review.');
}
