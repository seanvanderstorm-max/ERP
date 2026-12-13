import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {commercialReadGrants} from '../src/service-commercial/records.js';
import {withScope} from '../src/db/scope.js';
import {serviceTicketFixture,type TicketValues} from './helpers/service-ticket-fixture.js';

test('whole-cent service costs are private and pin exact field and financial histories across retries, conflicts and revocation',async()=>{
  const f=await serviceTicketFixture();
  const writer={...f.writer,grants:[...commercialReadGrants,'cost:write']};
  const reader={...f.reader,grants:[...commercialReadGrants]};
  const offsite={...f.offsite,grants:[...writer.grants]},foreign={...f.otherCompany,grants:[...writer.grants]};
  const app=createApp({pool:f.db.pool,authenticate:async key=>key==='finance'?writer:key==='read'?reader:key==='off'?offsite:foreign});
  try{
    const before=await f.effects(),ticket=await f.open(),p='/v1/jobs/'+f.job.id+'/service-tickets/'+ticket.id+'/commercial';
    for(const actor of [writer,reader,offsite,foreign])await f.db.owner.query(
      'UPDATE roof_ops.identity_member SET grants=(SELECT ARRAY(SELECT DISTINCT g FROM unnest(grants || $2::text[]) g)) WHERE id=$1',
      [actor.subject,actor.grants]);
    const get=(suffix='',who='finance')=>app.inject({url:p+suffix,headers:{authorization:who}});
    const add=(kind:string,body:object,key:string=randomUUID(),actor='finance')=>app.inject({method:'POST',url:p+'/observations/'+kind,
      headers:{authorization:actor,'idempotency-key':key},payload:body});
    let field=ticket;
    const record=async(kind:string,values:TicketValues)=>{
      const r=await f.post('/'+ticket.id+'/observations/'+kind,{expectedRevision:field.revision,expectedSha256:field.latestSha256,values});
      assert.equal(r.statusCode,201,r.body);field=r.json().ticket;return r.json().event;
    };
    assert.equal((await get()).json().forms.some((form:{kind:string})=>form.kind==='labor_cost'),false);
    const time={technician:'Alex',workedOn:'2025-05-05',startTime:'09:00',endTime:'09:30',work:'Inspect parapet'};
    const labor=await record('labor_time',time);
    const snapshot=(await get()).json();assert.equal(snapshot.revision,0);assert.equal(snapshot.latestSha256,null);
    assert.ok(snapshot.forms.some((form:{kind:string})=>form.kind==='labor_cost'));
    const body={expectedTicketRevision:field.revision,expectedTicketSha256:field.latestSha256,expectedRevision:0,expectedSha256:null,
      values:{labor:labor.id,rateCents:101,source:'Private hourly costing basis'}};
    const key=randomUUID(),created=await add('labor_cost',body,key);
    assert.equal(created.statusCode,201,created.body);
    const event=created.json().event;
    assert.equal(event.amountCents,'51');assert.equal(event.ticketSha256,labor.sha256);
    assert.equal((await get('','read')).json().forms.length,0);
    assert.equal((await get('/history','read')).json().items[0].id,event.id);
    assert.equal((await add('labor_cost',body,randomUUID(),'read')).statusCode,403);
    assert.equal((await get('','off')).statusCode,404);assert.equal((await get('','foreign')).statusCode,404);
    assert.equal((await f.app.inject({url:p,headers:{authorization:'reader'}})).statusCode,403);
    for(const route of [f.path,f.path+'/'+ticket.id,f.path+'/'+ticket.id+'/history','/v1/service-dispatch']){
      const pub=await f.app.inject({url:route,headers:{authorization:'reader'}});
      assert.equal(pub.statusCode,200,pub.body);
      assert.ok(!pub.body.includes(body.values.source)&&!pub.body.includes('rateCents')&&!pub.body.includes(event.id),route);
    }
    assert.equal((await add('labor_cost',{...body,values:{...body.values,rateCents:102}},key)).statusCode,409);
    assert.equal((await add('labor_cost',body)).statusCode,409);
    const current={...body,expectedRevision:1,expectedSha256:event.sha256};
    assert.equal((await add('labor_cost',current)).statusCode,400);
    const second=await record('labor_time',{...time,startTime:'10:00',endTime:'10:01'});
    assert.equal((await add('labor_cost',{...current,values:{...body.values,labor:second.id}})).statusCode,409);
    assert.deepEqual((await add('labor_cost',body,key)).json(),{event,replayed:true});
    const next={...current,expectedTicketRevision:field.revision,expectedTicketSha256:field.latestSha256,
      values:{...body.values,labor:second.id,rateCents:0}};
    const both=await Promise.all([add('labor_cost',next),add('labor_cost',next)]);
    assert.deepEqual(both.map(r=>r.statusCode).sort(),[201,409]);
    const page=(await get('/history?limit=1')).json();assert.equal(page.items[0].amountCents,'0');assert.equal(page.nextBeforeRevision,2);
    assert.deepEqual((await get('/history?limit=1&beforeRevision=2')).json(),{items:[event],nextBeforeRevision:null});
    const voidTime=await record('labor_time',{...time,startTime:'11:00',endTime:'11:15'});
    const voidForm=(await f.get('/forms/labor_void')).json().form;
    const voidFields:TicketValues={};
    for(const f of voidForm.fields)voidFields[f.key]=f.type==='event-reference'?voidTime.id:f.type==='date'?'2025-05-06':'Duplicate onsite record';
    await record('labor_void',voidFields);
    assert.equal((await add('labor_cost',{...next,expectedRevision:2,expectedSha256:page.items[0].sha256,
      expectedTicketRevision:field.revision,expectedTicketSha256:field.latestSha256,values:{...next.values,labor:voidTime.id}})).statusCode,400);
    const leave=await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'cost:read') WHERE id=$1",[writer.subject]);
    assert.equal(leave.rowCount,1);
    assert.equal((await add('labor_cost',body,key)).statusCode,403);assert.equal((await get('/history')).statusCode,403);
    assert.equal((await withScope(f.db.pool,foreign,c=>c.query('SELECT * FROM roof_ops.service_commercial_event'))).rowCount,0);
    assert.deepEqual(await f.effects(),before);
  }finally{await app.close();await f.close();}
});
