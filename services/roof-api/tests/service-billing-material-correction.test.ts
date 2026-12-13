import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isActiveCost} from '../src/service-commercial/cost-math.js';
import type {CommercialSource} from '../src/service-commercial/forms.js';
import {billingCases,billingFixture,billingSetup} from './helpers/service-billing-cases.js';

type Fixt=Awaited<ReturnType<typeof billingFixture>>;
async function materialFixture(f:Fixt){
  const s=await billingSetup(f,'P7EZ');let ticket=s.ticket;
  async function field(kind:string,values:object,status=201){
    const r=await f.f.post('/'+ticket.id+'/observations/'+kind,{expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values});
    assert.equal(r.statusCode,status,r.body);if(status===201)ticket=r.json().ticket;return r.json().event;
  }
  async function desk(kind:string,values:object,status=201,actor='writer'){
    const h=(await s.get()).json(),r=await s.post(kind,{expectedRevision:h.revision,expectedSha256:h.latestSha256,
      expectedTicketRevision:h.ticketRevision,expectedTicketSha256:h.ticketSha256,values},actor);
    assert.equal(r.statusCode,status,r.body);return r.json().event;
  }
  const correct=(id:unknown,status=201)=>field('part_quantity_void',{entry:id,correctedOn:'2025-05-11',source:'Inventory audit',
    reason:'Correct inaccurate service quantity'},status);
  return {s,field,desk,correct};
}

test('corrected installations and returns release only their own pickup quantities and invalidate dependent valuations',async()=>{
  const f=await billingFixture();
  try{
    const {s,field,desk,correct}=await materialFixture(f),before=await f.f.effects(),installed=s.events.get('P7EO')!;
    const charge=await desk('part_charge',s.values);assert.equal(charge.amountCents,'5650');
    const returned={pickup:s.events.get('P7CP')!.id,quantity:1,returnedOn:'2025-05-03',destination:'Warehouse',reference:'Receipt R3'};
    const receipt=await field('part_unused',returned);
    const original=installed as unknown as {values:Record<string,string|number>};
    await field('part_use',{...original.values,reference:'New record'},400);
    const v=await correct(installed.id);await correct(installed.id,400);
    const cost=s.events.get('P7EQ')! as unknown as CommercialSource;
    assert.equal(isActiveCost([cost,v],cost),false);
    await desk('part_cost',{use:installed.id,rateCents:4235,source:'Vendor sheet'},400);
    await desk('part_charge',s.values,400);
    await field('part_use',{...original.values,quantity:2},400);
    const replacement=await field('part_use',original.values);
    const newCost=await desk('part_cost',{use:replacement.id,rateCents:4235,source:'Vendor sheet'});
    assert.equal(newCost.amountCents,'4235');
    await correct(receipt.id);await correct(receipt.id,400);
    await field('part_unused',{...returned,quantity:2},400);
    await field('part_unused',returned);
    await field('part_use',{...original.values,reference:'Extra'},400);
    assert.deepEqual(before,await f.f.effects());
  }finally{await f.close();}
});

if(billingCases.P7FJ)test('an externally issued service materials invoice retains its exact amount after a field correction',async()=>{
  const f=await billingFixture();
  try{
    const {s,field,desk,correct}=await materialFixture(f),before=await f.f.effects();
    const line=await desk('part_charge',s.values);
    const repair=await field('repair',{completedOn:'2025-05-04',technician:'Pat',area:'West',performed:'Installed flashing'});
    const ack=await field('completion_ack',{repair:repair.id,scope:s.events.get('P7CM')!.id,ackOn:'2025-05-05',contact:'Owner',outcome:'Accepted',reference:'Field sign-off'});
    const p=await desk('billing_packet',{terms:s.values.terms,ack:ack.id,preparedOn:'2025-05-06',confirmedCents:5650,reference:'Packet M',basis:'One unit installed'});
    const review=await desk('packet_review',{packet:p.id,decision:'Approved',reviewedOn:'2025-05-07',reason:'Installation verified'},201,'reviewer');
    const invoice=await desk('invoice_observed',{review:review.id,system:'QuickBooks',invoiceRef:'M-15 line 1',issuedOn:'2025-05-08',invoiceCents:5650});
    await correct(s.events.get('P7EO')!.id);
    await desk('bill_line_void',{line:line.id,source:'Changed field record',reason:'Recheck installed quantity'},400,'reviewer');
    const history=(await s.get('/history?limit=100')).json().items;
    assert.deepEqual(history.find((e:{id:string})=>e.id===invoice.id),invoice);
    assert.equal(invoice.amountCents,'5650');assert.deepEqual(before,await f.f.effects());
  }finally{await f.close();}
});
