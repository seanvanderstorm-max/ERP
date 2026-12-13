import assert from 'node:assert/strict';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export const heldCheckRegister=page=>page.getByRole('region',{name:'Mortgage and joint checks',exact:true});
export async function newHeldCheck(page,fixture,checks,{reference,amount,type='mortgage_held',holder='Synthetic mortgage servicer',date=fixture.claim.data.lossDate}){
  const path='/v1/claims/'+fixture.claim.id+'/held-checks';
  await button(checks,'Record held check').click();
  await checks.getByLabel('Check type').selectOption(type);
  await checks.getByLabel('Check reference',{exact:true}).fill(reference);await checks.getByLabel('Check holder',{exact:true}).fill(holder);
  await checks.getByLabel('Source reference',{exact:true}).fill('Synthetic custody slip '+reference);
  await checks.getByLabel('Check date',{exact:true}).fill(date);await checks.getByLabel('Check amount (USD)',{exact:true}).fill(amount);
  const {event}=await savedCommand(page,path,()=>button(checks,'Save held check').click());
  await checks.getByText('Held check recorded.',{exact:true}).waitFor();
  return event;
}
export async function releaseHeldCheck(page,checks,fixture,event,reference,amount){
  const path='/v1/claims/'+fixture.claim.id+'/held-checks/'+event.checkId+'/releases';
  await button(checks,'Record check release').click();await checks.getByLabel('Release reference',{exact:true}).fill(reference);
  await checks.getByLabel('Source reference',{exact:true}).fill('Synthetic bank release '+reference);
  await checks.getByLabel('Release date',{exact:true}).fill(fixture.claim.data.lossDate);
  await checks.getByLabel('Released amount (USD)',{exact:true}).fill(amount);
  const result=await savedCommand(page,path,()=>button(checks,'Save reported release').click());return result.event;
}
export async function readMortgageCase(page,checks,path){
  const area=checks.getByRole('region',{name:'Mortgage collection case',exact:true});
  const control=area.getByRole('button',{name:/^(Open|Refresh) mortgage case$/});
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),control.click()]);
  assert.equal(r.status(),200,await r.text());return {area,report:await r.json()};
}
export async function createMortgageCase(page,fixture,{partiallyReleased=false}={}){
  const checks=heldCheckRegister(page);await button(checks,'Open check register').click();
  const reference='MORT-TEST-401';
  const initial=await newHeldCheck(page,fixture,checks,{reference,amount:'1500.01'});
  const current=partiallyReleased?await releaseHeldCheck(page,checks,fixture,initial,'EARLIER-1','100.00'):initial;
  const base='/v1/claims/'+fixture.claim.id+'/held-checks/'+current.checkId+'/mortgage-case';
  const {area,report}=await readMortgageCase(page,checks,base);
  assert.equal(report.case,null);assert.equal(report.canOpen,true);
  await area.getByLabel('Payer on held check',{exact:true}).fill('Synthetic property insurance');
  await area.getByLabel('Payer source reference',{exact:true}).fill('Carrier remittance statement 501');
  const {event}=await savedCommand(page,base,()=>button(area,'Save mortgage collection case').click());
  const saved=await readMortgageCase(page,checks,base);
  assert.equal(saved.report.case.heldCheck.sha256,current.sha256);
  return {base,checks,area,reference,initial,current,opening:event,case:saved.report.case};
}
