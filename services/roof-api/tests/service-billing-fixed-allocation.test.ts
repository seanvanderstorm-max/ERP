import assert from 'node:assert/strict';
import {test} from 'node:test';
import {billingFixture,billingSetup} from './helpers/service-billing-cases.js';
import {absorbedKinds,chargeKinds,scopeLines,sumCents} from '../src/service-commercial/billing-rules.js';
import type {CommercialSource} from '../src/service-commercial/forms.js';

test('fixed fees can cover several actual costs without charging again, and allocated costs must be released before the fee changes',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7FC'),before=await fixture.f.effects();
    let ticket=s.ticket;
    async function field(kind:string,values:object){
      const r=await fixture.f.post('/'+ticket.id+'/observations/'+kind,{expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values});
      assert.equal(r.statusCode,201,r.body);ticket=r.json().ticket;return r.json().event;
    }
    async function send(kind:string,values:object,status=201,actor='writer'){
      const h=(await s.get()).json(),r=await s.post(kind,{expectedRevision:h.revision,expectedSha256:h.latestSha256,expectedTicketRevision:h.ticketRevision,
        expectedTicketSha256:h.ticketSha256,values},actor);
      assert.equal(r.statusCode,status,r.body);return r.json().event;
    }
    const terms=String(s.events.get('P7EW')!.id),fee=await send('fixed_charge',s.values);
    const time=await field('labor_time',{technician:'Tech FP-1',workedOn:'2025-05-04',startTime:'08:00',endTime:'09:00',work:'Flashed roof hatch'});
    const cost=await send('labor_cost',{labor:time.id,rateCents:5500,source:'Internal costing sheet'});
    const expense=await send('service_expense',{category:'Parking',spentOn:'2025-05-04',vendor:'Parking garage',reference:'Receipt Q2',
      costCents:400,purpose:'Repair location parking'});
    const apply=(feeId:string,costId:string)=>({terms,fee:feeId,cost:costId,source:'Roof hatch fixed agreement'});
    const allocation=await send('fixed_cost_allocation',apply(fee.id,cost.id));
    const parking=await send('fixed_cost_allocation',apply(fee.id,expense.id));
    assert.equal(allocation.amountCents,'0');assert.equal(parking.amountCents,'0');
    await send('fixed_cost_allocation',apply(fee.id,cost.id),400);
    const scope=await field('scope',{area:'Rear dormer',work:'Separate roof repair',targetOn:'2025-05-06',preparedBy:'Service lead'});
    const auth=await field('authorization',{scope:scope.id,decision:'Authorized',decidedOn:'2025-05-04',contact:'Owner',source:'Other scope consent'});
    const other=await send('billing_terms',{authorization:auth.id,method:'Fixed repair',limitCents:20000,authorizedOn:'2025-05-04',
      source:'Other repair agreement',authorizedBy:'Owner'});
    await send('fixed_cost_allocation',{...apply(fee.id,cost.id),terms:other.id},400);
    async function reverse(id:string,status=201){
      return send('bill_line_void',{line:id,source:'Corrected fixed agreement',reason:'Contract adjusted'},status,'reviewer');
    }
    await reverse(fee.id,400);await reverse(cost.id,400);
    await reverse(allocation.id);await reverse(fee.id,400);await reverse(parking.id);await reverse(fee.id);
    const next=await send('fixed_charge',{...s.values,chargeCents:15500,source:'Fixed fee amendment'});
    await send('fixed_cost_allocation',apply(fee.id,cost.id),400);
    await send('fixed_cost_allocation',apply(next.id,cost.id));await send('fixed_cost_allocation',apply(next.id,expense.id));
    const current=await s.get('/history?limit=100'),history=current.json().items as CommercialSource[];
    const lines=scopeLines(history,terms);
    assert.equal(sumCents(lines.filter(e=>chargeKinds.includes(e.kind))),15500n);
    assert.equal(sumCents(lines.filter(e=>absorbedKinds.includes(e.kind))),0n);
    assert.equal(sumCents(history.filter(e=>['labor_cost','service_expense'].includes(e.kind))),5900n);
    assert.equal(lines.filter(e=>e.kind==='fixed_cost_allocation').length,2);
    assert.deepEqual(await fixture.f.effects(),before);
  }finally{await fixture.close();}
});
