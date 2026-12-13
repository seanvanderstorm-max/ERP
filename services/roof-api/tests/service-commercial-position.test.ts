import assert from 'node:assert/strict';
import {test} from 'node:test';
import {billingCases,billingFixture,billingSetup} from './helpers/service-billing-cases.js';
import {sampleFields} from './helpers/service-ticket-cases.js';

test('service reconciliation links two immutable histories and separates outside invoice allocations from ticket costs and charges',async()=>{
  const fixture=await billingFixture();
  try{
    const before=await fixture.f.effects(),s=await billingSetup(fixture,'P7FL');
    const get=async(suffix:string)=>{
      const result=await s.get('/position'+suffix,'view');assert.equal(result.statusCode,200,result.body);return result.json();
    };
    const {totals,counts,positionSha256}=await get('');
    assert.deepEqual(totals,{actualCents:'6650',chargeCents:'9500',absorbedCents:'0',unallocatedCents:'0',
      observedInvoiceCents:'9500',observedCreditCents:'2500',observedNetCents:'7000'});
    assert.equal(counts.reconciled,0);assert.equal(counts.stale,0);assert.equal(counts.awaitingInvoice,0);assert.equal(counts.awaitingReconciliation,1);
    const added=await s.post('invoice_reconcile',await s.command(s.values),'reviewer');assert.equal(added.statusCode,201,added.body);
    const updated=await get('');assert.equal(updated.counts.reconciled,1);assert.equal(updated.counts.readyToHandoff,1);assert.equal(updated.counts.awaitingReconciliation,0);
    assert.notEqual(updated.positionSha256,positionSha256);
    assert.equal((await s.get('/position/sources?expectedPositionSha256='+positionSha256)).statusCode,409);
    const seen:string[]=[];let cursor:string|null=null;
    do{
      const p=await get('/sources?limit=3&expectedPositionSha256='+updated.positionSha256+(cursor?'&afterId='+cursor:''));
      seen.push(...p.items.map((i:{id:string})=>i.id));cursor=p.nextAfterId;
    }while(cursor);
    assert.equal(new Set(seen).size,updated.sourceCount);assert.deepEqual(seen,[...seen].sort());
    for(const [category,phase,stream] of [['actual','P7EN','commercial'],['charge','P7EY','commercial'],['credit','P7FK','commercial']] as const){
      const e=s.events.get(phase)!,list=await get('/sources?category='+category);
      assert.deepEqual(list.items.map((i:{id:string})=>i.id),[e.id]);assert.equal(list.items[0].stream,stream);
      const detail=await get('/sources/'+e.id+'?expectedSha256='+e.sha256);assert.equal(detail.event.sha256,e.sha256);assert.equal(detail.form.kind,e.kind);
    }
    const labor=s.events.get('P7EL')!,cost=s.events.get('P7EN')!,invoice=s.events.get('P7FJ')!,review=s.events.get('P7FI')!;
    const costDetail=await get('/sources/'+cost.id+'?expectedSha256='+cost.sha256);
    assert.deepEqual(costDetail.references.labor,{id:labor.id,kind:labor.kind,title:'Record technician time',stream:'field',revision:labor.revision,sha256:labor.sha256});
    assert.deepEqual((await get('/sources/'+labor.id+'?expectedSha256='+costDetail.references.labor.sha256)).references,{});
    const approval=(await get('/sources/'+invoice.id+'?expectedSha256='+invoice.sha256)).references.review;
    assert.equal(approval.stream,'commercial');assert.equal(approval.sha256,review.sha256);
    assert.equal((await get('/sources/'+approval.id+'?expectedSha256='+approval.sha256)).event.id,review.id);
    assert.equal((await s.get('/position/sources/'+labor.id+'?expectedSha256='+'0'.repeat(64))).statusCode,409);
    assert.equal((await s.get('/position/sources?category=actual&afterId='+labor.id)).statusCode,400);
    for(const actor of ['reader','field'])assert.equal((await s.get('/position/sources/'+labor.id,actor)).statusCode,403);
    for(const actor of ['outside','foreign'])assert.equal((await s.get('/position',actor)).statusCode,404);
    // A later documented credit changes the invoice comparison until a fresh matched reconciliation exists.
    const credit=await s.post('credit_observed',await s.command({...sampleFields(billingCases.P7FK!.values,s.events),
      creditCents:100,creditRef:'Second memo',creditedOn:'2025-05-10'}));assert.equal(credit.statusCode,201,credit.body);
    const changed=await get('');assert.equal(changed.totals.observedNetCents,'6900');assert.equal(changed.counts.reconciled,0);
    assert.equal(changed.counts.readyToHandoff,0);assert.equal(changed.counts.stale,1);assert.equal(changed.counts.awaitingReconciliation,1);
    const stale=await get('/sources?category=stale');assert.equal(stale.items[0].id,added.json().event.id);
    assert.deepEqual(await fixture.f.effects(),before);
  }finally{await fixture.close();}
});

test('service agreement cost stays visible as absorbed and the customer charge stays zero',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7FD');const before=(await s.get('/position','view')).json();
    assert.ok(before.counts.unallocated>0);const evidence=(await s.get('/position/sources?category=unallocated','view')).json();
    assert.ok(evidence.items[0].categories.includes('actual'));assert.ok(evidence.items[0].categories.includes('unallocated'));
    const result=await s.post(s.scenario.kind,await s.command(s.values),s.scenario.actor);assert.equal(result.statusCode,201,result.body);
    const report=(await s.get('/position','view')).json();assert.equal(report.totals.actualCents,before.totals.actualCents);
    assert.equal(report.totals.absorbedCents,result.json().event.amountCents);assert.equal(report.totals.chargeCents,'0');
    assert.equal(report.totals.unallocatedCents,'0');assert.equal(report.absorbedByKind.included_cost,result.json().event.amountCents);
  }finally{await fixture.close();}
});

test('fixed fees show each assigned cost and the exact evidence chain without a second charge',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7FC');
    const add=async(kind:string,values:object)=>{const r=await s.post(kind,await s.command(values));assert.equal(r.statusCode,201,r.body);return r.json().event;};
    const cost=await add('service_expense',sampleFields(billingCases.P7ET!.values,s.events)),fee=await add('fixed_charge',s.values);
    const before=(await s.get('/position','view')).json();assert.equal(before.counts.unallocated,1);
    const allocated=await add('fixed_cost_allocation',{terms:fee.values.terms,fee:fee.id,cost:cost.id,source:'Actual receipt belongs to the flat repair'});
    const after=(await s.get('/position','view')).json();assert.equal(after.counts.unallocated,0);
    assert.equal(after.totals.chargeCents,before.totals.chargeCents);assert.equal(after.totals.actualCents,cost.amountCents);assert.equal(after.totals.absorbedCents,'0');
    const evidence=(await s.get('/position/sources?category=fixed_fee','view')).json().items;
    assert.deepEqual(evidence.map((e:{id:string})=>e.id),[allocated.id,fee.id,cost.id].sort());
    const detail=(await s.get('/position/sources/'+allocated.id+'?expectedSha256='+allocated.sha256,'view')).json();
    assert.equal(detail.references.fee.sha256,fee.sha256);assert.equal(detail.references.cost.sha256,cost.sha256);
  }finally{await fixture.close();}
});

test('a voided material installation drops out of actual and unpriced amounts and flags its retained charge',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7EZ'),response=await s.post(s.scenario.kind,await s.command(s.values));
    assert.equal(response.statusCode,201,response.body);
    const cost=s.events.get('P7EQ')!,line=response.json().event,installed=s.events.get('P7EO')!,before=(await s.get('/position','view')).json();
    assert.equal(before.totals.actualCents,cost.amountCents);assert.equal(before.totals.chargeCents,line.amountCents);
    const correction=await fixture.f.post('/'+s.ticket.id+'/observations/part_quantity_void',{expectedRevision:s.ticket.revision,expectedSha256:s.ticket.latestSha256,
      values:{entry:installed.id,correctedOn:'2025-05-10',source:'Corrected installation evidence',reason:'The crew counted this installation twice.'}});
    assert.equal(correction.statusCode,201,correction.body);
    const updated=(await s.get('/position','view')).json();
    assert.equal(updated.totals.actualCents,'0');assert.equal(updated.totals.chargeCents,line.amountCents);assert.equal(updated.counts.unpriced,0);
    const stale=(await s.get('/position/sources?category=stale','view')).json();
    assert.deepEqual(stale.items.map((e:{id:string})=>e.id),[line.id,cost.id].sort());
  }finally{await fixture.close();}
});

test('a pending controller review is held separately from later field changes that invalidate the packet',async()=>{
  const fixture=await billingFixture();
  try{
    const s=await billingSetup(fixture,'P7FH');
    const save=async(phase:string)=>{
      const action=billingCases[phase]!,values=sampleFields(action.values,s.events);
      const response=await s.post(action.kind,await s.command(values),action.actor);assert.equal(response.statusCode,201,response.body);
      s.events.set(phase,response.json().event);return response.json().event;
    };
    await save('P7FH');let report=(await s.get('/position','view')).json();assert.equal(report.counts.awaitingReview,1);
    const hold=await save('P7FM');report=(await s.get('/position','view')).json();assert.equal(report.counts.held,1);assert.equal(report.counts.stale,0);
    assert.equal((await s.get('/position/sources?category=hold','view')).json().items[0].id,hold.id);
    await save('P7FN');report=(await s.get('/position','view')).json();assert.equal(report.counts.held,0);assert.equal(report.counts.awaitingReview,1);
    await save('P7FI');report=(await s.get('/position','view')).json();assert.equal(report.counts.awaitingInvoice,1);assert.equal(report.counts.awaitingReview,0);
    assert.ok(report.flags.includes('awaiting_invoice'));
    const event=await fixture.f.post('/'+s.ticket.id+'/observations/labor_time',{expectedRevision:s.ticket.revision,expectedSha256:s.ticket.latestSha256,
      values:{technician:'Another Tech',workedOn:'2025-05-05',startTime:'11:00',endTime:'12:00',work:'Checked the new seam.'}});
    assert.equal(event.statusCode,201,event.body);report=(await s.get('/position','view')).json();
    assert.equal(report.counts.awaitingReview,0);assert.equal(report.counts.awaitingInvoice,0);assert.equal(report.counts.stale,1);assert.equal(report.counts.unpriced,1);
  }finally{await fixture.close();}
});
