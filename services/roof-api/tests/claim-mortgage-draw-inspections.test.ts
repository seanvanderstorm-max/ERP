import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {caseHead,mortgageDrawFixture} from './helpers/mortgage-draw.js';

test('draw inspections retain date-only and replacement appointments, the lender terms reviewed for each and the actual instant on a repeated local hour',async()=>{
  const f=await mortgageDrawFixture();
  try{
    const before=(await f.get(f.C)).json();assert.deepEqual(before.inspections,{items:[],count:0});assert.equal(before.case.inspections,undefined);
    assert.equal((await f.get(f.C,'reader')).json().canManageInspections,false);
    assert.equal((await f.post(f.C,f.schedule,randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),resp=await f.post(f.C,f.schedule,key);assert.equal(resp.statusCode,201,resp.body);const a=resp.json().event;
    assert.equal(a.data.terms.sha256,f.draw.sha256);assert.equal(a.data.previousAppointment,null);assert.equal(a.data.scheduledAtUtc,null);
    const revise=await f.post(f.C,{action:'revise_draw_terms',...caseHead(a),drawId:f.draw.id,termsSha256:f.draw.sha256,conditions:'Meet the field inspector',
      lenderName:f.drawTerms.lenderName,maximumCents:'9400',termsDate:null,sourceReference:'Draw notice A2',reason:'New field visit instructions'});
    assert.equal(revise.statusCode,201,revise.body);const terms=revise.json().event;
    const move={action:'reschedule_inspection',...caseHead(terms),inspectionId:a.id,appointmentSha256:a.sha256,termsSha256:terms.sha256,
      scheduledDate:'2026-11-01',scheduledAt:'2026-11-01T01:15:00-06:00',inspectorName:'M. Johnson',location:'Meet at west roof access',
      sourceReference:'Inspector message 13',reason:'Lender assigned an exact time and entrance'};
    assert.equal((await f.post(f.C,{...move,termsSha256:f.draw.sha256})).statusCode,409);const replacement=await f.post(f.C,move);
    assert.equal(replacement.statusCode,201,replacement.body);const b=replacement.json().event,view=(await f.get(f.C)).json(),i=view.inspections.items[0];
    assert.equal(b.data.previousAppointment.sha256,a.sha256);assert.equal(b.data.terms.sha256,terms.sha256);assert.equal(b.data.scheduledAtUtc,'2026-11-01T07:15:00.000Z');
    assert.equal(i.appointment.sha256,b.sha256);assert.equal(i.inspectionId,a.id);assert.equal(i.status,'scheduled');assert.deepEqual(view.currentCheck,before.currentCheck);
    assert.deepEqual(i.appointments.map((v:Record<string,any>)=>[v.event.sha256,v.terms.sha256,v.scheduledAt,v.reason]),[[a.sha256,f.draw.sha256,null,null],[b.sha256,terms.sha256,move.scheduledAt,move.reason]]);
    assert.equal(view.draws.items[0].remainingCents,'9400');assert.deepEqual(view.case.inspections,view.inspections);
    assert.deepEqual((await f.post(f.C,f.schedule,key)).json().event,a);
    assert.deepEqual((await f.get('/handoff')).json().report.mortgageCases[0].case.inspections,view.inspections);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).mortgageCaseEvents?.slice(-3).map(r=>r.event.id),[a.id,terms.id,b.id]);
  }finally{await f.close();}
});
test('a draw appointment rejects mismatched civil dates, duplicate source references, stale reschedules and another draw’s term pin',async()=>{
  const f=await mortgageDrawFixture();
  try{
    for(const invalid of [{scheduledDate:'2026-02-30'},{scheduledAt:'2026-11-02T01:00:00Z'},{scheduledAt:'2026-11-01T01:00:00'},{location:''},{inspectorName:''}]){
      assert.equal((await f.post(f.C,{...f.schedule,...invalid})).statusCode,400);
    }
    assert.equal((await f.post(f.C,{...f.schedule,drawId:randomUUID()})).statusCode,409);
    const a=(await f.post(f.C,f.schedule)).json().event;assert.equal((await f.post(f.C,{...f.schedule,...caseHead(a),inspectionReference:' a-INSPECTION   1 '})).statusCode,409);
    const b=(await f.post(f.C,{...f.drawTerms,...caseHead(a),drawReference:'Draw B'})).json().event;
    assert.equal((await f.post(f.C,{...f.schedule,...caseHead(b),drawId:b.id})).statusCode,409);
    const second=await f.post(f.C,{...f.schedule,...caseHead(b),drawId:b.id,termsSha256:b.sha256});assert.equal(second.statusCode,201,second.body);
    const cmd={action:'reschedule_inspection',...caseHead(second.json().event),inspectionId:a.id,appointmentSha256:a.sha256,termsSha256:f.draw.sha256,
      scheduledDate:f.schedule.scheduledDate,scheduledAt:null,inspectorName:f.schedule.inspectorName,location:null,sourceReference:'Call 22',reason:'Proposed replacement slot'};
    assert.equal((await f.post(f.C,cmd)).statusCode,409);
    const race=await Promise.all(['2026-10-27','2026-11-11'].map(scheduledDate=>f.post(f.C,{...cmd,scheduledDate})));assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const saved=race.find(r=>r.statusCode===201)!.json().event;assert.equal((await f.post(f.C,{...cmd,...caseHead(saved),scheduledDate:'2026-12-01'})).statusCode,409);
    const inspections=(await f.get(f.C)).json().inspections;assert.equal(inspections.count,2);
    assert.deepEqual(inspections.items.map((r:Record<string,any>)=>r.appointments.length),[2,1]);
  }finally{await f.close();}
});
