import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {billingFixture,billingSetup} from './helpers/service-billing-cases.js';
import {addDispatchJob,dispatchTicket} from './helpers/service-dispatch-fixture.js';
import {openingValues} from './helpers/service-ticket-fixture.js';

test('billing queue selects and pages eligible scoped tickets past 2,000 and resolves its last priced source',async()=>{
  const fixture=await billingFixture();
  try{
    const {f}=fixture,before=await f.effects(),s=await billingSetup(fixture,'P7EN');
    const accepted=await s.post(s.scenario.kind,await s.command(s.values));
    assert.equal(accepted.statusCode,201,accepted.body);
    const priced=accepted.json().event;
    await f.open({...openingValues,subject:'Intake without costing activity'});
    const excluded=new Set<string>();
    for(const actor of ['offsite','otherCompany'] as const){
      const job=await addDispatchJob(f,'RESTRICTED-'+actor,actor);
      const ticket=await dispatchTicket(f,job,{...openingValues,subject:'Restricted service ticket'},actor);
      await ticket.record('labor_time',{technician:'Another branch technician',workedOn:'2025-05-01',
        startTime:'10:00',endTime:'11:00',work:'Out-of-scope synthetic labor.'});
      excluded.add(ticket.id);
    }
    const physical=s.events.get('P7EL')!;
    const expected=new Set<string>([s.ticket.id]);
    // Replicate the accepted field shape. Each row gets its own identifiers, hashes, and previous-event binding.
    await withScope(f.db.pool,f.writer,async c=>{
      const opened=s.ticket.intake;
      const templates=[opened,physical];
      const events:{event:Record<string,unknown>;sha256:string;request_sha256:string}[][]=[[],[]];
      const tickets:{id:string;number:number}[]=[];
      for(let n=1;n<=2001;n++){
        const ticketId='00000000-0000-4000-8000-'+String(n).padStart(12,'0');
        assert.ok(ticketId<s.ticket.id);expected.add(ticketId);tickets.push({id:ticketId,number:n+2});
        let previous:string|null=null;
        for(const [i,template] of templates.entries()){
          const {sha256:_sha256,...base}=template;
          const values=i===1?{...base.values,technician:'Synthetic technician '+n}:base.values;
          const event={...base,id:randomUUID(),ticketId,previousSha256:previous,values};
          const sha256=proposalHash(event);
          const request=i===0?{jobId:f.job.id,ticketId:null,kind:'intake',jobRevision:f.job.revision,values:event.values}:
            {jobId:f.job.id,ticketId,kind:'labor_time',expectedRevision:1,expectedSha256:previous,values:event.values};
          events[i]!.push({event,sha256,request_sha256:proposalHash(request)});previous=sha256;
        }
      }
      await c.query(`INSERT INTO roof_ops.service_ticket(tenant_id,entity_id,id,job_id,branch_id,customer_id,property_id,job_revision,number)
        SELECT $1,$2,q.id,$3,$4,$5,$6,$7,q.number FROM jsonb_to_recordset($8) q(id uuid,number integer)`,
        [f.writer.tenantId,f.writer.entityId,f.job.id,f.job.branchId,f.customer.id,f.property.id,f.job.revision,JSON.stringify(tickets)]);
      for(const batch of events){
        await c.query(`INSERT INTO roof_ops.service_ticket_event(tenant_id,entity_id,id,ticket_id,job_id,revision,previous_revision,
          previous_sha256,actor,kind,event,sha256,request_key,request_sha256)
          SELECT $1,$2,(e.event->>'id')::uuid,(e.event->>'ticketId')::uuid,$3,(e.event->>'revision')::int,
          nullif((e.event->>'revision')::int-1,0),e.event->>'previousSha256',$4,e.event->>'kind',e.event,
          e.sha256,e.event->>'id',e.request_sha256 FROM jsonb_to_recordset($5) e(event jsonb,sha256 text,request_sha256 text)`,
          [f.writer.tenantId,f.writer.entityId,f.job.id,f.writer.subject,JSON.stringify(batch)]);
      }
    });
    const url='/v1/service-commercial-queue';
    const query=(parameters:URLSearchParams,actor='view')=>fixture.app.inject({url:url+'?'+parameters,headers:{authorization:actor}});
    type Page={items:{ticketId:string;jobId:string}[];nextCursor:string|null};
    const page=async(filter:string,limit:number,cursor?:string,actor?:string)=>{
      const params=new URLSearchParams({filter,status:'open',limit:String(limit)});if(cursor)params.set('cursor',cursor);
      const res=await query(params,actor);assert.equal(res.statusCode,200,res.body);return res.json() as Page;
    };
    const seen:string[]=[];let cursor:string|undefined,pages=0;
    do{
      const result=await page('all',100,cursor);assert.ok(result.items.length);
      for(const row of result.items){assert.equal(row.jobId,f.job.id);assert.ok(!excluded.has(row.ticketId));seen.push(row.ticketId);}
      if(result.nextCursor&&pages===0){
        const wrongFilter=await query(new URLSearchParams({filter:'unpriced',status:'open',limit:'100',cursor:result.nextCursor}));
        assert.equal(wrongFilter.statusCode,400,wrongFilter.body);
      }
      cursor=result.nextCursor??undefined;assert.ok(++pages<=21,'Queue cursor must advance');
    }while(cursor);
    assert.equal(pages,21);assert.deepEqual(seen,[...expected].sort());assert.equal(seen.at(-1),s.ticket.id);
    assert.deepEqual((await page('unallocated',10)).items.map(row=>row.ticketId),[s.ticket.id]);
    assert.deepEqual((await page('reconciled',10)).items,[]);
    const pending=await page('unpriced',100);assert.equal(pending.items.length,100);assert.ok(pending.nextCursor);
    assert.ok(pending.items.every(row=>row.ticketId!==s.ticket.id));
    const closed=await query(new URLSearchParams({status:'closed',filter:'all'}));
    assert.equal(closed.statusCode,200,closed.body);assert.deepEqual(closed.json().items,[]);
    for(const actor of ['outside','foreign']){
      const scoped=await page('all',10,undefined,actor);assert.equal(scoped.items.length,1);
      assert.ok(excluded.delete(scoped.items[0]!.ticketId));
    }
    for(const actor of ['field','reader'])assert.equal((await query(new URLSearchParams(),actor)).statusCode,403);
    const report=await s.get('/position','view');assert.equal(report.statusCode,200,report.body);
    const response=await s.get('/position/sources/'+priced.id+'?expectedSha256='+priced.sha256,'view');
    assert.equal(response.statusCode,200,response.body);assert.ok(response.body.includes(priced.sha256));
    assert.deepEqual(await f.effects(),before);
  }finally{await fixture.close();}
});
