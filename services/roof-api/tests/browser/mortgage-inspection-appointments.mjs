import assert from 'node:assert/strict';
import {createMortgageCase,readMortgageCase} from './mortgage-case-fixture.mjs';
import {addDraw} from './mortgage-draw-fixture.mjs';
import {scheduleInspection} from './mortgage-inspection-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyInspectionAppointments(page,fixture){
  const s=await createMortgageCase(page,fixture),stamp=Date.parse(fixture.claim.data.lossDate+'T12:00:00Z');
  const day=n=>new Date(stamp+n*86400000).toISOString().slice(0,10);
  const draws=[];
  for(const [reference,amount] of [['ROOF-1','800.00'],['ROOF-2','400.00']])draws.push(await addDraw(page,s,
    {reference,amount,lender:'Synthetic lender',conditions:'Inspection evidence required for this draw.',source:'Synthetic lender schedule '+reference}));
  const first=await scheduleInspection(page,s,draws[0],{reference:'INSP-A',date:day(2),inspector:'County roof inspection desk',source:'Lender scheduling note A'});
  const second=await scheduleInspection(page,s,draws[1],{reference:'INSP-B',date:day(3),time:'14:15:00',offset:'Z',inspector:'Beth Jones',location:'Rear slope',source:'Lender note B'});
  await button(draws[0].article,'Revise draw terms').click();
  await draws[0].article.getByRole('textbox',{name:/^Revised draw conditions/}).fill('Inspect the north entry and include a dated roof diagram.');
  await draws[0].article.getByLabel('Revised terms source',{exact:true}).fill('Lender inspection addendum A2');
  await draws[0].article.getByLabel('Draw revision reason',{exact:true}).fill('Current drawings call for the north entry inspection.');
  const {event:terms}=await savedCommand(page,s.base,()=>button(draws[0].article,'Save revised draw terms').click());
  await button(first.article,'Reschedule inspection').click();
  for(const [label,value] of Object.entries({'Revised inspection date':day(4),'Revised inspection local time':'09:15:20','Revised inspection UTC offset':'-06:00',
    'Revised inspector or desk':'Sam Morgan','Revised inspection location':'North entry','Revised inspection source':'Updated lender appointment A2',
    'Reschedule reason':'Inspector was reassigned and confirmed a new time.'})){
    await first.article.getByLabel(label,{exact:true}).fill(value);
  }
  const {event:revision}=await savedCommand(page,s.base,()=>button(first.article,'Save rescheduled inspection').click());
  const {report}=await readMortgageCase(page,s.checks,s.base);
  const current=report.inspections.items.find(i=>i.inspectionId===first.id),other=report.inspections.items.find(i=>i.inspectionId===second.id);
  assert.equal(report.inspections.count,2);assert.equal(current.drawId,draws[0].id);assert.equal(other.drawId,draws[1].id);
  assert.equal(current.appointments.length,2);assert.equal(current.appointment.sha256,revision.sha256);
  assert.equal(current.appointments[0].event.sha256,first.event.sha256);assert.equal(current.appointments[0].scheduledAt,null);
  assert.equal(current.appointments[0].terms.sha256,draws[0].event.sha256);assert.equal(current.appointments[1].terms.sha256,terms.sha256);
  assert.equal(current.scheduledDate,day(4));assert.equal(Date.parse(current.scheduledAtUtc),Date.parse(day(4)+'T09:15:20-06:00'));
  assert.equal(current.inspectorName,'Sam Morgan');assert.equal(other.appointment.sha256,second.event.sha256);assert.equal(other.appointments.length,1);
  await first.article.locator('summary').filter({hasText:'Inspection appointment history'}).click();
  const text=await first.article.innerText();
  for(const value of [day(2),day(4),'County roof inspection desk','Sam Morgan','Updated lender appointment A2'])assert.ok(text.includes(value),value+' missing from appointment history');
  assert.equal(report.currentCheck.sha256,s.current.sha256);
  console.log('P7IO signed-in Chromium scheduled two inspections against different draws, changed a date-only appointment to a time with an explicit UTC offset on revised lender terms, and reopened both the original appointment and its replacement without changing the other draw.');
}
