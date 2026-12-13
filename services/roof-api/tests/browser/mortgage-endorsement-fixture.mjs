import assert from 'node:assert/strict';
import {createMortgageCase} from './mortgage-case-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export function endorsementCard(panel,payee){
  const name='Required endorsement '+payee.name+(payee.reference?' · '+payee.reference:'');
  return panel.getByRole('article',{name,exact:true});
}
export async function addRequirement(page,state,payee){
  const panel=state.area.getByRole('region',{name:'Required endorsements',exact:true});
  await panel.getByLabel('Named payee',{exact:true}).fill(payee.name);
  await panel.getByLabel('Payee reference',{exact:true}).fill(payee.reference??'');
  await panel.getByLabel('Lender instruction source',{exact:true}).fill(payee.source);
  if(payee.date)await panel.getByLabel('Lender instruction date',{exact:true}).fill(payee.date);
  const {event}=await savedCommand(page,state.base,()=>button(panel,'Add required endorsement').click());
  assert.equal(event.data.payeeId,event.id);
  const article=endorsementCard(panel,payee);
  await article.getByText(/^Outstanding · Lender instruction/).waitFor();
  return {...payee,id:event.id,event,article};
}
export async function createEndorsementRequirements(page,fixture){
  const state=await createMortgageCase(page,fixture);
  const date=fixture.claim.data.lossDate;
  const payees=[];
  for(const payee of [
    {name:'Jordan Lee',reference:'OWNER-12',source:'Lender letter page 1 · owner endorsement',date},
    {name:'Jordan Lee',reference:'TRUSTEE-51',source:'Trust endorsement instructions page 4',date}
  ])payees.push(await addRequirement(page,state,payee));
  const endorsements=state.area.getByRole('region',{name:'Required endorsements',exact:true});
  return {...state,payees,endorsements};
}
