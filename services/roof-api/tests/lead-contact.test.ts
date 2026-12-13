import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {completedEstimateSource} from './helpers/estimate-data.js';
import {crmCommand,crmRead} from '../src/crm/service.js';

test('P9FB contact attempts retain channel, actor and server time and survive replay once',async()=>{
  const db=await setupDatabase();
  try{
    const f=await completedEstimateSource(db);
    const lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id}) as Record<string,any>;
    const input={channel:'phone',outcome:'attempted',note:'Left a callback number'};
    const send=()=>crmCommand(db.pool,f.ctx,'contact',input,'contact-repeat',lead.id,lead.revision);
    const [a,b]=await Promise.all([send(),send()]);
    assert.deepEqual(a.result,b.result);assert.notEqual(a.replayed,b.replayed);
    const history=await crmRead(db.pool,f.ctx,'activities',{id:lead.id}) as {records:Record<string,any>[]};
    const events=history.records.filter(row=>row.contactOutcome==='attempted');
    assert.equal(events.length,1);const [event]=events;assert.ok(event);assert.equal(event.contactChannel,'phone');
    assert.equal(event.actor,f.ctx.subject);assert.ok(Number.isFinite(Date.parse(event.createdAt)));
    assert.equal(event.afterSnapshot.stageCode,lead.stageCode);
    await assert.rejects(crmCommand(db.pool,f.ctx,'contact',{...input,channel:'other'},'bad-channel',lead.id,lead.revision),{status:400});
    await assert.rejects(crmCommand(db.pool,{...f.ctx,grants:['leads:read']},'contact',input,'read-only',lead.id,lead.revision),{status:403});
  }finally{await db.close();}
});

test('P9FC a conversation is distinct from a previous unanswered phone call',async()=>{
  const db=await setupDatabase();
  try{
    const f=await completedEstimateSource(db);
    const lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id}) as Record<string,any>;
    const attempt=await crmCommand(db.pool,f.ctx,'contact',{channel:'phone',outcome:'attempted',note:''},'first-attempt',lead.id,lead.revision);
    const result=await crmCommand(db.pool,f.ctx,'contact',{channel:'text',outcome:'connected',note:'Customer replied'},'first-reply',lead.id,attempt.result.record.revision);
    const history=await crmRead(db.pool,f.ctx,'activities',{id:lead.id}) as {records:Record<string,any>[]};
    assert.deepEqual(history.records.filter(e=>e.contactOutcome).map(e=>[e.contactOutcome,e.contactChannel]),[['attempted','phone'],['connected','text']]);
    assert.equal(result.result.record.stageCode,lead.stageCode);
  }finally{await db.close();}
});

test('P9FD void a contact once while retaining the original and its reason',async()=>{
  const db=await setupDatabase();
  try{
    const f=await completedEstimateSource(db);
    const lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id}) as Record<string,any>;
    const original=await crmCommand(db.pool,f.ctx,'contact',{channel:'phone',outcome:'attempted',note:''},'call',lead.id,lead.revision);
    const input={activityId:original.result.activityId,note:'Logged on the wrong lead'};
    const correct=()=>crmCommand(db.pool,f.ctx,'contact.correct',input,'void-call',lead.id,original.result.record.revision);
    const fixed=await correct();assert.deepEqual(fixed.result,(await correct()).result);
    await assert.rejects(crmCommand(db.pool,f.ctx,'contact.correct',input,'void-again',lead.id,fixed.result.record.revision),{code:'CONTACT_CHANGED'});
    const history=await crmRead(db.pool,f.ctx,'activities',{id:lead.id}) as {records:Record<string,any>[]};
    assert.equal(history.records.find(r=>r.id===input.activityId)?.contactOutcome,'attempted');
    assert.equal(history.records.find(r=>r.correctsContactId===input.activityId)?.note,input.note);
  }finally{await db.close();}
});

test('P9FE correct and re-record a contact in the scoped lead catalog',async()=>{
  const db=await setupDatabase();
  try{
    const f=await completedEstimateSource(db);
    const {leadsCatalog}=await import('../src/leads-catalog/service.js');
    const member={...f.ctx,subject:f.member.id};
    const read=async()=>(await leadsCatalog(db.pool,member)).records.find(r=>r.id===f.lead.id) as Record<string,any>;
    const lead=await read();assert.equal(lead.firstRecordedContactAt,null);
    const claim={channel:'text',outcome:'connected',note:''};
    const attempt=await crmCommand(db.pool,f.ctx,'contact',claim,'first-text',lead.id,lead.revision);
    assert.ok(Number.isFinite(Date.parse((await read()).firstRecordedContactAt)));
    await crmCommand(db.pool,f.ctx,'contact.correct',{activityId:attempt.result.activityId,note:'Wrong lead'},'wrong-lead',lead.id,attempt.result.record.revision);
    assert.equal((await read()).firstRecordedContactAt,null);
  }finally{await db.close();}
});

test('P9FG a callback remains with its owner until the eligible recipient accepts',async()=>{
  const db=await setupDatabase();
  try{
    const f=await completedEstimateSource(db);
    const {provisionMembership,operatingGrants}=await import('../scripts/provision-identity.js');
    const user=await provisionMembership(db.owner,{issuer:'https://callback.invalid',subject:'recipient',tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchIds:[...f.ctx.branchIds],grants:[...operatingGrants],operator:'test',reason:'Synthetic callback'});
    const lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id}) as Record<string,any>;
    const start=await crmCommand(db.pool,f.ctx,'update',{nextAction:'Confirm inspection'},'callback-task',lead.id,lead.revision);
    const offer=await crmCommand(db.pool,f.ctx,'callback.offer',{recipientId:user.id},'offer',lead.id,start.result.record.revision);
    assert.equal(offer.result.record.ownerId,lead.ownerId);
    await assert.rejects(crmCommand(db.pool,f.ctx,'callback.accept',{},'wrong-recipient',lead.id,offer.result.record.revision),{status:403});
    const recipient={...f.ctx,subject:user.id};
    const accept=()=>crmCommand(db.pool,recipient,'callback.accept',{},'accept',lead.id,offer.result.record.revision);
    const accepted=await accept();assert.deepEqual(accepted.result,(await accept()).result);
    assert.equal(accepted.result.record.ownerId,user.id);assert.equal(accepted.result.record.pendingCallbackOwnerId,null);
  }finally{await db.close();}
});

test('P9FI rescheduling a missed callback retains its previous date and explanation',async()=>{
  const db=await setupDatabase();
  try{
    const f=await completedEstimateSource(db);
    const lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id}) as Record<string,any>;
    const start=await crmCommand(db.pool,f.ctx,'update',{nextAction:'Call customer',dueDate:'2001-01-02'},'missed-callback',lead.id,lead.revision);
    const data={dueDate:'2099-02-03',timeZone:'America/Chicago',reason:'Customer requested a different day'};
    await assert.rejects(crmCommand(db.pool,f.ctx,'callback.reschedule',{...data,dueDate:'2000-01-01'},'old-date',lead.id,start.result.record.revision),{status:422});
    const changed=await crmCommand(db.pool,f.ctx,'callback.reschedule',data,'change-date',lead.id,start.result.record.revision);
    const history=await crmRead(db.pool,f.ctx,'activities',{id:lead.id}) as {records:Record<string,any>[]};
    const log=history.records.find(r=>r.id===changed.result.activityId);assert.ok(log);
    assert.equal(log.beforeSnapshot.dueDate,'2001-01-02');assert.equal(log.afterSnapshot.dueDate,data.dueDate);assert.equal(log.note,data.reason);
  }finally{await db.close();}
});

test('P9FK pinned pipeline cutoff retains a won lead after reopening and traces a later response',async()=>{
  const db=await setupDatabase();
  try{
    const f=await completedEstimateSource(db),member={...f.ctx,subject:f.member.id};
    const {leadResponseReconciliation}=await import('../src/leads-catalog/service.js');
    const day=new Date().toISOString().slice(0,10),input={day,zone:'UTC'};
    const lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id}) as Record<string,any>;
    const won=await crmCommand(db.pool,f.ctx,'update',{stageCode:'won',qualificationNote:'Agreement recorded'},'won',lead.id,lead.revision);
    await db.owner.query('SELECT pg_sleep(0.01)');
    const a=await leadResponseReconciliation(db.pool,member,input);
    assert.deepEqual(a.groups,[{stage:'won',total:1,contacted:0,reopened:0}]);
    const reopened=await crmCommand(db.pool,f.ctx,'update',{stageCode:'new',reopen:true},'reopened',lead.id,won.result.record.revision);
    await crmCommand(db.pool,f.ctx,'contact',{channel:'phone',outcome:'connected',note:''},'call',lead.id,reopened.result.record.revision);
    await db.owner.query('SELECT pg_sleep(0.01)');
    assert.deepEqual((await leadResponseReconciliation(db.pool,member,{...input,asOf:a.asOf})).groups,a.groups);
    const b=await leadResponseReconciliation(db.pool,member,input);assert.deepEqual(b.groups,[{stage:'new',total:1,contacted:1,reopened:1}]);assert.equal(b.records[0].id,lead.id);
  }finally{await db.close();}
});
