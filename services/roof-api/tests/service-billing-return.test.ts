import assert from 'node:assert/strict';
import {test} from 'node:test';
import {billingFixture,billingSetup} from './helpers/service-billing-cases.js';

test('a returned controller handoff requires fresh reconciliation before resubmission and respects all current holds',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7FP'),before=await fixture.f.effects();
    const send=async(kind:string,values:object,who='writer')=>s.post(kind,await s.command(values),who);
    const first=await send('handoff_receipt',{...s.values,outcome:'Returned for correction',followUpOn:'2025-05-14'},'reviewer');
    assert.equal(first.statusCode,201,first.body);
    const prior=s.events.get('P7FO')! as unknown as {values:Record<string,unknown>};
    const next={...prior.values,reference:'Handoff H-16',handedOn:'2025-05-13',followUpOn:'2025-05-15'};
    const stale=await send('controller_handoff',next);assert.equal(stale.statusCode,400,stale.body);
    const compared=await send('invoice_reconcile',{invoice:s.events.get('P7FJ')!.id,comparedOn:'2025-05-12',externalNetCents:7000,
      result:'Matched',source:'Rechecked after controller returned H-15'},'reviewer');
    assert.equal(compared.statusCode,201,compared.body);
    const held=await send('billing_hold',{category:'Missing evidence',reference:'Missing attachment',openedOn:'2025-05-12',
      followUpOn:'2025-05-13',owner:'Desk',detail:'Filed image unreadable'});assert.equal(held.statusCode,201,held.body);
    const newHandoff={...next,reconciliation:compared.json().event.id};
    assert.equal((await send('controller_handoff',newHandoff)).statusCode,400);
    const released=await send('hold_release',{hold:held.json().event.id,resolvedOn:'2025-05-13',resolution:'Legible copy received',source:'Corrected file'},'reviewer');
    assert.equal(released.statusCode,201,released.body);
    const sent=await send('controller_handoff',newHandoff);assert.equal(sent.statusCode,201,sent.body);
    const accepted=await send('handoff_receipt',{...s.values,handoff:sent.json().event.id,receivedOn:'2025-05-14',reference:'Receipt H-16'},'reviewer');
    assert.equal(accepted.statusCode,201,accepted.body);
    assert.deepEqual(await fixture.f.effects(),before);
  }finally{await fixture.close();}
});

test('a returned zero-charge allocation can be re-prepared without inventing an invoice or credit',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7FD'),before=await fixture.f.effects();let ticket=s.ticket;
    async function field(kind:string,values:object){
      const r=await fixture.f.post('/'+ticket.id+'/observations/'+kind,{expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values});
      assert.equal(r.statusCode,201,r.body);ticket=r.json().ticket;return r.json().event;
    }
    async function add(kind:string,values:object,actor='writer'){
      const state=(await s.get()).json();
      const r=await s.post(kind,{expectedRevision:state.revision,expectedSha256:state.latestSha256,
        expectedTicketRevision:state.ticketRevision,expectedTicketSha256:state.ticketSha256,values},actor);
      assert.equal(r.statusCode,201,r.body);return r.json().event;
    }
    const allocation=await add('included_cost',s.values);assert.equal(allocation.amountCents,'6650');
    const repair=await field('repair',{completedOn:'2025-05-04',technician:'Tech 14',area:'Roof hatch',performed:'Resealed curb'});
    const ack=await field('completion_ack',{repair:repair.id,scope:s.events.get('P7CM')!.id,ackOn:'2025-05-05',
      contact:'Owner',outcome:'Accepted',reference:'Site acceptance'});
    const packet={terms:s.events.get('P7EW')!.id,ack:ack.id,preparedOn:'2025-05-07',confirmedCents:0,basis:'Included ticket allocation'};
    async function deliver(ref:string){
      const p=await add('billing_packet',{...packet,reference:'packet-'+ref});assert.equal(p.amountCents,'0');
      const approval=await add('packet_review',{packet:p.id,decision:'Approved',reviewedOn:'2025-05-08',reason:'Agreement verified'},'reviewer');
      return add('controller_handoff',{review:approval.id,handedOn:'2025-05-09',followUpOn:'2025-05-10',desk:'Controller',reference:'handoff-'+ref});
    }
    const initial=await deliver('1');
    await add('handoff_receipt',{handoff:initial.id,receivedOn:'2025-05-09',outcome:'Returned for correction',
      reference:'Review evidence',notes:'Clarify coverage',followUpOn:'2025-05-09'},'reviewer');
    const final=await deliver('2');
    await add('handoff_receipt',{handoff:final.id,receivedOn:'2025-05-09',outcome:'Accepted',reference:'Acceptance',
      notes:'Coverage evidence filed'},'reviewer');
    assert.deepEqual(await fixture.f.effects(),before);
  }finally{await fixture.close();}
});
