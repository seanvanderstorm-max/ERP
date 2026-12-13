import assert from 'node:assert/strict';
import {test} from 'node:test';
import {billingFixture,billingSetup} from './helpers/service-billing-cases.js';

test('a corrected field interval invalidates a prepared packet until its charge and cost are reversed',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7FI'),f=fixture.f,before=await f.effects();
    const submit=async(kind:string,values:object,actor='writer')=>{
      const state=(await s.get()).json();
      return s.post(kind,{expectedRevision:state.revision,expectedSha256:state.latestSha256,
        expectedTicketRevision:state.ticketRevision,expectedTicketSha256:state.ticketSha256,values},actor);
    };
    const get=(phase:string)=>{const id=s.events.get('P7'+phase)?.id;assert.equal(typeof id,'string');return String(id);};
    const response=await f.post('/'+s.ticket.id+'/observations/labor_void',{
      expectedRevision:s.ticket.revision,expectedSha256:s.ticket.latestSha256,
      values:{labor:get('EL'),voidedOn:'2025-05-04',reason:'Clock sheet included travel time'}
    });
    assert.equal(response.statusCode,201,response.body);
    const rejected=await submit('packet_review',s.values,'reviewer');
    assert.equal(rejected.statusCode,400,rejected.body);
    const correction=(line:string|number)=>({line,source:'Rate correction 5',reason:'Voided time in field history'});
    assert.equal((await submit('bill_line_void',correction(get('EN')),'reviewer')).statusCode,400);
    const reviewer=fixture.actors.reviewer!;
    fixture.actors.reviewer={...reviewer,grants:reviewer.grants.filter(g=>g!=='cost:review')};
    try{
      const denied=await submit('bill_line_void',correction(get('EY')),'reviewer');
      assert.equal(denied.statusCode,403,denied.body);
    }finally{fixture.actors.reviewer=reviewer;}
    const charge=await submit('bill_line_void',correction(get('EY')),'reviewer');
    assert.equal(charge.statusCode,201,charge.body);assert.equal(charge.json().event.amountCents,'-9500');
    const cost=await submit('bill_line_void',correction(get('EN')),'reviewer');
    assert.equal(cost.statusCode,201,cost.body);assert.equal(cost.json().event.amountCents,'-6650');
    const old=await submit('labor_cost',{labor:get('EL'),rateCents:4200,source:'Sheet 5'});
    assert.equal(old.statusCode,400,old.body);
    assert.deepEqual(await f.effects(),before);
  }finally{await fixture.close();}
});

test('retained charges set the floor for a scope amendment and earlier terms cannot price new work',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7FI');
    const root=s.events.get('P7EW')!.id,authorization=s.events.get('P7CN')!.id;
    const amend=(limitCents:number)=>({authority:root,previous:root,authorization,method:'Time and materials',limitCents,
      authorizedOn:'2025-05-06',authorizedBy:'Property manager',source:'Customer amendment 7',reason:'Reset maximum to the performed work'});
    const below=await s.post('billing_amend',await s.command(amend(9499)));assert.equal(below.statusCode,400,below.body);
    const exact=await s.post('billing_amend',await s.command(amend(9500)));assert.equal(exact.statusCode,201,exact.body);
    const stale=await s.post('packet_review',await s.command(s.values),'reviewer');assert.equal(stale.statusCode,400,stale.body);
    const reversal=await s.post('bill_line_void',await s.command({line:s.events.get('P7EY')!.id,source:'Rate correction 8',reason:'Customer rate updated'}),'reviewer');
    assert.equal(reversal.statusCode,201,reversal.body);
    const charge={terms:root,cost:s.events.get('P7EN')!.id,rateCents:6000,source:'Current rate sheet'};
    assert.equal((await s.post('labor_charge',await s.command(charge))).statusCode,400);
    const newTerms=exact.json().event.id;
    assert.equal((await s.post('labor_charge',await s.command({...charge,terms:newTerms,rateCents:6001}))).statusCode,400);
    const replacement=await s.post('labor_charge',await s.command({...charge,terms:newTerms}));
    assert.equal(replacement.statusCode,201,replacement.body);assert.equal(replacement.json().event.amountCents,'9500');
  }finally{await fixture.close();}
});
