import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {billingCases,billingFixture,billingSetup} from './helpers/service-billing-cases.js';
import {addDispatchJob,dispatchTicket} from './helpers/service-dispatch-fixture.js';
import {sampleFields,serviceCases} from './helpers/service-ticket-cases.js';

test('current service billing queue follows open and closed work, access changes, and outstanding costing before financial records exist',async()=>{
  const env=await billingFixture();
  try{
    const {f}=env,s=await billingSetup(env,'P7EN'),initial=await f.effects();
    const pending=await dispatchTicket(f,f.job),archivedJob=await addDispatchJob(f,'ARCHIVE-1');
    const archived=await dispatchTicket(f,archivedJob);
    await f.open();
    const recorded=await s.post(s.scenario.kind,await s.command(s.values));assert.equal(recorded.statusCode,201,recorded.body);
    for(const t of [pending,archived])await t.record('labor_time',{...sampleFields(serviceCases.P7EL!.values,new Map()),technician:'Field tech '+t.id});
    await pending.record('close',sampleFields(serviceCases.P7DC!.values,new Map()));
    const archive=await f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+archivedJob.id,
      headers:{authorization:'writer','idempotency-key':randomUUID(),'if-match':'"'+archivedJob.revision+'"'},payload:{state:'archived'}});
    assert.equal(archive.statusCode,200,archive.body);
    const get=(query:string,actor='view')=>env.app.inject({url:'/v1/service-commercial-queue'+query,headers:{authorization:actor}});
    const page=async(query:string)=>{const r=await get(query);assert.equal(r.statusCode,200,r.body);return r.json();};
    const fresh=await page('?status=closed&filter=unpriced');assert.equal(fresh.items.length,1);assert.equal(fresh.items[0].ticketId,pending.id);
    assert.equal(fresh.items[0].revision,0);assert.equal(fresh.items[0].counts.unpriced,1);
    const rolling=await page('?status=all&filter=all&limit=1');assert.ok(rolling.nextCursor);
    const next=await page('?status=all&filter=all&limit=1&cursor='+rolling.nextCursor);assert.equal(next.nextCursor,null);
    assert.deepEqual([rolling.items[0].ticketId,next.items[0].ticketId],[s.ticket.id,pending.id].sort());
    assert.equal((await get('?status=closed&filter=all&limit=1&cursor='+rolling.nextCursor)).statusCode,400);
    assert.equal((await get('?status=all&filter=all&limit=1&cursor='+rolling.nextCursor,'writer')).statusCode,400);
    assert.equal((await get('?filter=unknown')).statusCode,400);
    const allocated=await page('?status=open&filter=unallocated');assert.equal(allocated.items[0].ticketId,s.ticket.id);
    const matched=(await s.get('/position','view')).json();assert.deepEqual(allocated.items[0].totals,matched.totals);
    assert.equal(allocated.items[0].positionSha256,matched.positionSha256);
    assert.deepEqual((await page('?filter=reconciled')).items,[]);
    for(const actor of ['foreign','outside']){const res=await get('',actor);assert.deepEqual(res.json().items,[]);}
    for(const actor of ['reader','field'])assert.equal((await get('',actor)).statusCode,403);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'billing:read') WHERE id=$1",[env.actors.view!.subject]);
    assert.equal((await get('')).statusCode,403);assert.deepEqual(await f.effects(),initial);
  }finally{await env.close();}
});

test('service billing queue separates approved work awaiting invoicing from outside invoices needing comparison',async()=>{
  const env=await billingFixture();
  try{
    const s=await billingSetup(env,'P7FJ');
    const page=async(filter:string)=>{
      const response=await env.app.inject({url:'/v1/service-commercial-queue?filter='+filter,headers:{authorization:'view'}});
      assert.equal(response.statusCode,200,response.body);return response.json().items;
    };
    const save=async(phase:string,additional:Record<string,string|number>={})=>{
      const action=billingCases[phase]!,values={...sampleFields(action.values,s.events),...additional};
      const response=await s.post(action.kind,await s.command(values),action.actor);assert.equal(response.statusCode,201,response.body);
      s.events.set(phase,response.json().event);
    };
    const ticket=s.ticket.id;
    let rows=await page('awaiting_invoice');assert.deepEqual(rows.map((x:{ticketId:string})=>x.ticketId),[ticket]);assert.equal(rows[0].counts.awaitingInvoice,1);
    assert.deepEqual(await page('awaiting_reconciliation'),[]);
    await save('P7FM');rows=await page('awaiting_invoice');assert.ok(rows[0].flags.includes('held'));assert.equal(rows[0].counts.stale,0);
    await save('P7FN');await save('P7FJ');assert.deepEqual(await page('awaiting_invoice'),[]);
    rows=await page('awaiting_reconciliation');assert.equal(rows[0].ticketId,ticket);assert.equal(rows[0].counts.awaitingReconciliation,1);
    await save('P7FL',{result:'Difference',externalNetCents:9400,explanation:'Controller is investigating an outside difference.'});
    rows=await page('awaiting_reconciliation');assert.ok(rows[0].flags.includes('stale'));
    await save('P7FL',{result:'Matched',externalNetCents:9500,source:'Follow-up match using the issued amount'});
    assert.deepEqual(await page('awaiting_reconciliation'),[]);assert.equal((await page('ready_to_handoff'))[0].ticketId,ticket);
    await save('P7FO');await save('P7FP',{outcome:'Returned for correction',followUpOn:'2025-05-13'});
    assert.equal((await page('awaiting_reconciliation'))[0].ticketId,ticket);assert.deepEqual(await page('reconciled'),[]);
    await save('P7FL',{externalNetCents:9500,source:'Recheck after controller return',comparedOn:'2025-05-12'});
    assert.deepEqual(await page('awaiting_reconciliation'),[]);assert.equal((await page('ready_to_handoff'))[0].ticketId,ticket);
  }finally{await env.close();}
});
