import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {nightCrew} from './helpers/night-crew.js';
import {crewVisits} from '../src/production/crew-visits.js';
test('P9FV a Texas overnight booking intersects both local work dates and excludes neighboring dates',async()=>{
 const db=await setupDatabase();
 try{
   const {f,plan}=await nightCrew(db);
   for(const [day,count] of [['2026-10-19',0],['2026-10-20',1],['2026-10-21',1],['2026-10-22',0]] as const){
     const result=await crewVisits(db.pool,f.writer,day);assert.equal(result.records.length,count);
     if(count){assert.equal(result.records[0]!.planId,plan.id);assert.equal(result.records[0]!.timeZone,'America/Chicago');}
   }
 }finally{await db.close();}
});

test('P9FW a schedule handoff rejects a different date or package before creating a field record',async()=>{
 const db=await setupDatabase();
 try{
   const {f}=await nightCrew(db),{fieldCommand}=await import('../src/field/service.js');
   const row=(await crewVisits(db.pool,f.writer,'2026-10-20')).records[0]!;
   const input={planId:row.planId,sourceVersionId:row.versionId,visitPackageKey:'roof',data:{fieldDate:'2026-10-19',timeZone:'America/Chicago'}};
   await assert.rejects(fieldCommand(db.pool,f.writer,'create',input,'wrong-date'),{code:'SCHEDULE_CHANGED'});
   await assert.rejects(fieldCommand(db.pool,f.writer,'create',{...input,visitPackageKey:'wrong'},'wrong-scope'),{code:'SCHEDULE_CHANGED'});
 }finally{await db.close();}
});

test('P9FX simultaneous field entries preserve a single draft that the crew calendar can resume',async()=>{
 const db=await setupDatabase();
 try{
   const {fieldFixture}=await import('./helpers/field-fixture.js'),{fieldCommand}=await import('../src/field/service.js');
   const f=await fieldFixture(db),row=(await crewVisits(db.pool,f.writer,'2026-10-20')).records[0]!;
   const data={...f.fieldData,fieldDate:'2026-10-20',actualIntervals:[]};
   const input={planId:row.planId,sourceVersionId:row.versionId,data,visitPackageKey:'roof'};
   const attempts=await Promise.allSettled(['alice','bob'].map(key=>fieldCommand(db.pool,f.writer,'create',input,key)));
   const accepted=attempts.find(v=>v.status==='fulfilled');assert.ok(accepted?.status==='fulfilled');assert.equal(attempts.filter(v=>v.status==='fulfilled').length,1);
   const saved=(await crewVisits(db.pool,f.writer,'2026-10-20')).records[0]!;
   assert.equal(saved.reportId,accepted.value.result.record.id);assert.equal(saved.reportState,'draft');
   const limited={...f.writer,grants:f.writer.grants.filter(g=>g!=='field:read')};assert.equal((await crewVisits(db.pool,limited,'2026-10-20')).records[0]!.reportId,null);
 }finally{await db.close();}
});

test('P9GB the next visit retains the original date and responsible person on an accepted blocker',async()=>{
 const db=await setupDatabase();
 try{
   const {fieldFixture}=await import('./helpers/field-fixture.js'),{carriedFieldBlockers}=await import('../src/field/service.js');
   const f=await fieldFixture(db),payload={...f.fieldData,blockers:f.fieldData.blockers.map(b=>({...b,responsibleParty:'Site superintendent'}))};
   const draft=(await f.createField(payload)).result.record,read=(day:string)=>carriedFieldBlockers(db.pool,f.writer,f.approvedPlan.id,day);
   const next=new Date(Date.parse(payload.fieldDate)+86400000).toISOString().slice(0,10);
   assert.equal((await read(next)).records.length,0);await f.acceptField(draft.id);
   assert.equal((await read(payload.fieldDate)).records.length,0);
   const rows=(await read(next)).records;assert.equal(rows.length,1);assert.deepEqual([rows[0].recordId,rows[0].date,rows[0].responsibleParty],[draft.id,payload.fieldDate,'Site superintendent']);
 }finally{await db.close();}
});

test('P9GC a missed visit is distinct from attendance and can be withdrawn with an audit revision',async()=>{
 const db=await setupDatabase();
 try{
   const {f,plan}=await nightCrew(db),{visitOutcome}=await import('../src/production/crew-visits.js');
   const row=(await crewVisits(db.pool,f.writer,'2026-10-20')).records[0]!,input={versionId:row.versionId,start:row.intervals[0].start,revision:0,reason:'weather',notes:'Rain closure'};
   const save=(key:string,p=input)=>visitOutcome(db.pool,f.writer,plan.id,p,key);
   assert.equal((await save('weather')).revision,1);assert.equal((await save('weather')).revision,1);
   await assert.rejects(save('stale',{...input,reason:'other'}),{code:'VISIT_CHANGED'});
   assert.equal((await save('withdraw',{...input,revision:1,reason:'withdrawn',notes:'Crew confirmed access'})).revision,2);
 }finally{await db.close();}
});

test('P9GD reliability distinguishes rescheduled and canceled slots from elapsed attendance',async()=>{
 const db=await setupDatabase();
 try{
   const {f,plan}=await nightCrew(db),{crewReliability}=await import('../src/production/crew-reliability.js'),{productionCommand}=await import('../src/production/service.js');
   const report=()=>crewReliability(db.pool,f.writer,'2026-10-19');
   assert.equal((await report()).counts.unreported,1);
   const revise=async(data:typeof f.planData,revision:number,tag:string)=>{
     await productionCommand(db.pool,f.writer,'revise',{reason:'Review shift change'},tag+'-revise',plan.id,revision);
     await productionCommand(db.pool,f.writer,'update',{data},tag+'-update',plan.id,revision+1);
     await f.approvePlan(plan.id,revision+2,tag);
   };
   await revise(f.planData,3,'reschedule');const moved=await report();assert.deepEqual([moved.counts.rescheduled,moved.counts.unreported,moved.eligible],[1,1,1]);
   await revise({...f.planData,cancelRequested:true},7,'cancel');const cancelled=await report();assert.deepEqual([cancelled.counts.rescheduled,cancelled.counts.cancelled,cancelled.eligible,cancelled.rate],[1,1,0,null]);
 }finally{await db.close();}
});

test('P9GE only current accepted installation editions contribute to like-unit package totals',async()=>{
 const db=await setupDatabase();
 try{
  const {installedFieldReports}=await import('./helpers/installed-field-reports.js'),{installedFieldWork}=await import('../src/field/service.js');
  const {f,correct}=await installedFieldReports(db),report=()=>installedFieldWork(db.pool,f.writer,f.job.id);
  assert.equal((await report()).groups[0].quantity,'5.5');await correct();const result=await report();
  assert.equal(result.groups[0].quantity,'3.5');assert.equal(result.records.length,2);assert.equal(result.unclassified,1);
 }finally{await db.close();}
});
