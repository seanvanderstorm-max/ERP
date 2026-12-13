import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {afterToday} from './collection-promise-fixture.mjs';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {assembleCostInventory,saveWholeCostClassification} from './wip-classification-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyStoredMaterialCosts(page,fixture){
  const setup=await createWipAssignment(page,fixture,{policyOptions:{extraRules:[['STOCK','materials','review_required','Confirm installation with a dated yard ticket.']]}});
  const state=await assembleCostInventory(page,fixture,[{ref:'MAT-42',category:'materials',amount:'1200.00',description:'Roofing panels ready for installation.'}],{setup});
  const klass=await saveWholeCostClassification(page,fixture,state,[{rule:'STOCK',disposition:'awaiting_evidence',reason:'Keep the invoice awaiting policy review until installation is verified.'}]);
  await klass.area.getByRole('region',{name:'Saved cost classification edition 1',exact:true}).waitFor();
  const key=state.inv.event.items[0].key,path=state.inv.path+'/materials/'+key;
  const area=state.inv.area;
  await button(area,'Open stored material costs').click();
  const start=await readOnClick(page,path,button(area,'Track material MAT-42 · 1'));
  const pos=area.getByRole('region',{name:'Material cost position',exact:true});
  const amounts=p=>[p.sourceCents,p.storedCents,p.installedFromStorageCents,p.untrackedCents];
  assert.deepEqual(amounts(start.position),['120000','0','0','120000']);
  const day=afterToday(0),yard='Main yard';
  async function form(action,note,proof,amount){
    await button(pos,action).click();
    await pos.getByLabel('Movement date',{exact:true}).fill(day);
    await pos.getByRole('textbox',{name:'Material movement reason',exact:true}).fill(note);
    await pos.getByLabel('External evidence reference',{exact:true}).fill(proof);
    await pos.getByLabel('Evidence SHA-256',{exact:true}).fill(createHash('sha256').update(proof).digest('hex'));
    if(action==='Record material storage')await pos.getByRole('textbox',{name:'Storage location',exact:true}).fill(yard);
    if(action==='Record material installation')await pos.getByRole('combobox',{name:'Storage location',exact:true}).selectOption(yard);
    if(amount)await pos.getByLabel('Material movement amount',{exact:true}).fill(amount);
  }
  async function submit(expected){
    const [details,saved]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),savedCommand(page,path,()=>button(pos,'Save material movement').click())]);
    assert.equal(details.status(),200,await details.text());const latest=await details.json();
    assert.deepEqual(amounts(latest.position),expected);
    assert.equal(BigInt(latest.position.sourceCents),BigInt(latest.position.storedCents)+BigInt(latest.position.installedFromStorageCents)+BigInt(latest.position.untrackedCents));
    return saved.event;
  }
  await form('Record material storage','Delivery received at the yard.','Receipt M-12','900.00');
  const store=await submit(['120000','90000','0','30000']);
  await form('Record material installation','Field crew installed panels from the main yard.','Installation report FL-1','901.00');
  await button(pos,'Save material movement').click();
  await pos.getByRole('alert').filter({hasText:/exceeds the amount held/}).waitFor();
  await pos.getByLabel('Material movement amount',{exact:true}).fill('300.00');
  const install=await submit(['120000','60000','30000','30000']);assert.equal(install.previousSha256,store.sha256);
  await form('Reverse material movement '+install.revision,'Installation entry belonged to next delivery.','Correction ticket M-12');
  const undo=await submit(['120000','90000','0','30000']);assert.equal(undo.previousSha256,install.sha256);
  const original=await readOnClick(page,path+'/revisions/'+install.revision,button(pos,'Open material movement '+install.revision));
  assert.equal(original.event.sha256,install.sha256);
  await pos.getByRole('region',{name:'Original material movement',exact:true}).getByText(/Installation report FL-1/).first().waitFor();
  const old=await readOnClick(page,klass.path+'/revisions/1',button(pos,'Open material cost classification'));
  assert.equal(old.event.sha256,klass.event.sha256);assert.equal(old.event.totals.awaitingEvidenceCents,'120000');
  await pos.getByRole('region',{name:'Saved cost classification edition 1',exact:true}).getByText(klass.event.sha256,{exact:true}).waitFor();
  console.log('P7JY signed-in Chromium tracked $900 stored and $300 installed against one $1,200 source, rejected a $901 installation, then reversed the $300 movement and reopened its original proof. The invoice and original policy classification stayed at $1,200.');
}
