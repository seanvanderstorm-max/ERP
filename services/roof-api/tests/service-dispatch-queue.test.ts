import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {provisionMembership} from '../scripts/provision-identity.js';
import {createApp} from '../src/http/app.js';
import {setupDatabase,countScopedRows} from './helpers/database.js';
import {branchAId,tenantAWriter} from './helpers/principals.js';
import {openingValues,serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {addDispatchJob,dispatchTicket} from './helpers/service-dispatch-fixture.js';

const route='/v1/service-dispatch',asOf='2025-05-05';

test('the dispatcher starts with zero jobs, zero tickets, and no financial setup',async()=>{
  const db=await setupDatabase();
  let app;
  try{
    const grants=['jobs:read'];
    const m=await provisionMembership(db.owner,{issuer:'https://dispatch.example.test',subject:'dispatcher',tenantId:tenantAWriter.tenantId,
      entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'fixture',reason:'Empty company service dispatch'});
    const ctx={...tenantAWriter,subject:m.id,grants};
    app=createApp({pool:db.pool,authenticate:async()=>ctx});
    assert.equal(await countScopedRows(db.pool,'job',ctx),0);
    const r=await app.inject({url:route+'?asOf='+asOf,headers:{authorization:'reader'}});
    assert.equal(r.statusCode,200,r.body);assert.deepEqual([r.json().asOf,r.json().items,r.json().nextCursor],[asOf,[],null]);
  }finally{await app?.close();await db.close();}
});

test('service dispatch scopes before paging and projects the latest follow-up, hold, priority, assignment and visit for each job',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects();
    const req=(q:Record<string,string>={},actor='reader')=>f.app.inject({url:route+'?'+new URLSearchParams({asOf,...q}),headers:{authorization:actor}});
    const read=async(q:Record<string,string>={},actor='reader')=>{const r=await req(q,actor);assert.equal(r.statusCode,200,r.body);return r.json();};
    const ids=(r:{items:{ticketId:string}[]})=>r.items.map(x=>x.ticketId);
    const other=await addDispatchJob(f,'SVC-2'),outside=await addDispatchJob(f,'PRIVATE-BRANCH','offsite'),foreign=await addDispatchJob(f,'PRIVATE-COMPANY','otherCompany');
    const a=await dispatchTicket(f,f.job,{...openingValues,subject:'Shared roof report',priority:'routine',followUpOn:'2025-05-04'});
    const b=await dispatchTicket(f,other,{...openingValues,subject:'Shared roof report',priority:'routine',followUpOn:null});
    const secret=await dispatchTicket(f,outside,{...openingValues,subject:'Out of branch'},'offsite');
    const otherCo=await dispatchTicket(f,foreign,{...openingValues,subject:'Out of company'},'otherCompany');
    assert.equal(a.number,1);assert.equal(b.number,1);assert.notEqual(a.id,b.id);
    assert.deepEqual(ids(await read()),[a.id,b.id]);
    assert.deepEqual(ids(await read({},'offsite')),[secret.id]);assert.deepEqual(ids(await read({},'otherCompany')),[otherCo.id]);
    assert.deepEqual(ids(await read({due:'overdue'})),[a.id]);assert.deepEqual(ids(await read({due:'undated'})),[b.id]);
    await a.record('triage',{reviewedOn:'2025-05-01',assessment:'Rush this leak',category:'Repair',priority:'Urgent'});
    await a.record('assignment',{assignedOn:'2025-05-01',technician:'Avery',trade:'Service crew',brief:'Assess leak'});
    const booking=await a.record('appointment',{visitOn:asOf,window:'Morning',contact:'Site manager',instructions:'Inspect roof'});
    await a.record('rebook',{previousVisit:booking.id,visitOn:'2025-05-06',window:'Afternoon',contact:'Site manager',reason:'Later site access'});
    const update={calledOn:'2025-05-01',contact:'Owner',outcome:'Reached customer',note:'Return call'};
    await a.record('callback',{...update,followUpOn:asOf});
    let row=(await read({due:'today',priority:'urgent'})).items[0];
    assert.deepEqual([row.ticketId,row.jobId,row.jobNumber,row.assignee,row.dueOn,row.dueSource,row.visitOn,row.visitSource,row.effectivePriority],
      [a.id,f.job.id,f.job.number,'Avery',asOf,'callback','2025-05-06','rebook','urgent']);
    const hold=await a.record('weather_hold',{reason:'Rain',startedOn:'2025-05-01',checkOn:'2025-05-07',impact:'Stop field work'});
    const held=await read({hold:'held',due:'upcoming'});assert.deepEqual(ids(held),[a.id]);
    assert.deepEqual([held.items[0].onHold,held.items[0].dueOn,held.items[0].dueSource],[true,'2025-05-07','weather_hold']);
    assert.deepEqual(ids(await read({hold:'clear'})),[b.id]);
    await a.record('weather_release',{hold:hold.id,releasedOn:'2025-05-02',visitOn:'2025-05-08',confirmedBy:'Supervisor',reason:'Safe to work'});
    row=(await read({due:'today'})).items[0];assert.deepEqual([row.dueSource,row.onHold,row.visitOn,row.visitSource],['callback',false,'2025-05-08','weather_release']);
    await a.record('callback',update);
    const undated=await read({due:'undated'});assert.deepEqual(ids(undated).sort(),[a.id,b.id].sort());
    assert.equal(undated.items.find((v:{ticketId:string})=>v.ticketId===a.id).dueOn,null);
    const first=await read({limit:'1'});assert.ok(first.nextCursor);
    const second=await read({limit:'1',cursor:first.nextCursor});assert.equal(second.nextCursor,null);
    assert.deepEqual([...ids(first),...ids(second)],[a.id,b.id].sort());
    assert.equal((await req({limit:'1',cursor:first.nextCursor,priority:'urgent'})).statusCode,400);
    assert.equal((await req({limit:'1',cursor:first.nextCursor},'offsite')).statusCode,400);
    await a.record('close',{closedOn:asOf,disposition:'Referred to another provider',reviewedBy:'Office',summary:'Referral complete'});
    assert.deepEqual(ids(await read()),[b.id]);const closed=await read({status:'closed'});assert.deepEqual(ids(closed),[a.id]);
    assert.deepEqual([closed.items[0].dueOn,closed.items[0].dueSource],[null,null]);
    assert.deepEqual(ids(await read({status:'all',due:'undated'})),[b.id]);
    await a.record('reopen',{reopenedOn:asOf,followUpOn:'2025-05-09',reportedBy:'Estimator',reason:'Referral sent us a question'});
    row=(await read({due:'upcoming'})).items[0];
    assert.deepEqual([row.ticketId,row.dueSource,row.dueOn,row.revision,row.latestSha256],[a.id,'reopen','2025-05-09',a.head().revision,a.head().latestSha256]);
    const archive=await f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+other.id,
      headers:{authorization:'writer','idempotency-key':randomUUID(),'if-match':'"'+other.revision+'"'},payload:{state:'archived'}});
    assert.equal(archive.statusCode,200,archive.body);assert.deepEqual(ids(await read({status:'all'})),[a.id]);
    for(const q of [{due:'bad'},{asOf:'2025-02-30'},{limit:'101'}] as Record<string,string>[])assert.equal((await req(q)).statusCode,400);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await req()).statusCode,403);assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
