import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {crewPrivate,crewTicket} from './helpers/crew-work-order-fixture.js';

test('crew work order exposes only current authorized crew fields, and rejects a changed ticket or site on reprint',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),{ticket,currentScope,prepare,authorize}=await crewTicket(f);
    const path='/'+ticket.id+'/work-order';
    const get=(sha?:string,actor='reader')=>f.get(path+(sha?'?expectedSha256='+sha:''),actor);
    const sheet=async()=>{
      const r=await get();assert.equal(r.statusCode,200,r.body);assert.match(r.headers['cache-control'] as string,/no-store/);
      const receipt=r.json();
      assert.equal(receipt.sha256,proposalHash({workOrder:receipt.workOrder,binding:receipt.binding}));
      assert.deepEqual(Object.keys(receipt).sort(),['binding','sha256','workOrder']);return receipt;
    };
    const address={addressLine1:'55 Service Way',city:'Fort Worth',stateCode:'TX',postalCode:'76102'};
    const empty={jobNumber:f.job.number,ticketNumber:1,subject:'Exterior flashing repair',status:'open',effectivePriority:'routine',serviceAddress:address,
      assignedTechnician:null,visitOn:null,visitWindow:null,onHold:false,entry:null,parking:null,authorizedScope:null};
    const initial=await sheet();assert.deepEqual(initial.workOrder,empty);
    assert.equal((await get(initial.sha256)).statusCode,200);
    const {scope,retired}=await prepare();
    const unsigned=await sheet();assert.equal(unsigned.workOrder.authorizedScope,null);
    assert.equal((await get(initial.sha256)).statusCode,409);
    await authorize(retired.id,'Authorized');
    assert.equal((await sheet()).workOrder.authorizedScope,null);
    await authorize(scope.id,'Authorized');
    const approved=await sheet();
    const expected={...empty,effectivePriority:'urgent',assignedTechnician:'Morgan',visitOn:'2025-06-04',visitWindow:'Afternoon',onHold:true,
      entry:'East walkway',parking:'North driveway',authorizedScope:currentScope};
    assert.deepEqual(approved.workOrder,expected);
    const visible=JSON.stringify(approved.workOrder);
    for(const s of [...Object.values(crewPrivate),f.job.id,f.writer.subject,ticket.id,ticket.head().latestSha256,'Superseded private proposal','Previous tech','Old parking'])
      assert.ok(!visible.includes(s),'Printable projection contains '+s);
    assert.deepEqual(approved.binding,{jobId:f.job.id,ticketId:ticket.id,branchId:f.job.branchId,ticketRevision:ticket.head().revision,
      ticketSha256:ticket.head().latestSha256,jobRevision:f.job.revision,propertyId:f.property.id,propertyRevision:f.property.revision});
    const first=await get(approved.sha256),again=await get(approved.sha256);assert.equal(again.body,first.body);
    const addressEdit=await f.app.inject({method:'PATCH',url:'/v1/operating-records/properties/'+f.property.id,
      headers:{authorization:'writer','idempotency-key':randomUUID(),'if-match':'"'+f.property.revision+'"'},payload:{addressLine1:'55 New Service Way'}});
    assert.equal(addressEdit.statusCode,200,addressEdit.body);
    assert.equal((await get(approved.sha256)).statusCode,409);
    const moved=await sheet();assert.equal(moved.workOrder.serviceAddress.addressLine1,'55 New Service Way');
    assert.equal(moved.binding.ticketRevision,approved.binding.ticketRevision);assert.equal(moved.binding.propertyRevision,approved.binding.propertyRevision+1);
    await authorize(scope.id,'Declined');assert.equal((await get(moved.sha256)).statusCode,409);
    const declined=await sheet();assert.equal(declined.workOrder.authorizedScope,null);
    for(const actor of ['offsite','otherCompany']){
      const r=await get(undefined,actor);assert.ok([403,404].includes(r.statusCode),r.body);assert.ok(!r.body.includes(address.city));
    }
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await get(declined.sha256,'reader')).statusCode,403);
    const headBefore=await f.get('/'+ticket.id+'/history','writer');
    assert.equal((await get(declined.sha256,'writer')).statusCode,200);
    const headAfter=await f.get('/'+ticket.id+'/history','writer');assert.equal(headAfter.body,headBefore.body);
    const other=await crewTicket(f);
    await other.ticket.record('close',{closedOn:'2025-05-05',disposition:'Referred to another provider',reviewedBy:'Office',summary:'Service closed'});
    assert.equal((await f.get('/'+other.ticket.id+'/work-order','writer')).statusCode,409);
    const archived=await f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+f.job.id,headers:{authorization:'writer',
      'idempotency-key':randomUUID(),'if-match':'"'+f.job.revision+'"'},payload:{state:'archived'}});
    assert.equal(archived.statusCode,200,archived.body);assert.equal((await get(undefined,'writer')).statusCode,409);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
