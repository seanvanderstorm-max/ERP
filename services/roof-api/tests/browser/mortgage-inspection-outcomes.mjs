import assert from 'node:assert/strict';
import {createMortgageCase,readMortgageCase} from './mortgage-case-fixture.mjs';
import {addDraw} from './mortgage-draw-fixture.mjs';
import {scheduleInspection} from './mortgage-inspection-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyInspectionOutcomes(page,fixture){
  const s=await createMortgageCase(page,fixture),date=fixture.claim.data.lossDate;
  const draw=await addDraw(page,s,{reference:'NORTH-DRAW',amount:'800.00',lender:'Synthetic mortgage desk',conditions:'Inspect completed work.',source:'Written inspection terms'});
  const inspection=await scheduleInspection(page,s,draw,{reference:'ROOF-INSP-51',date,inspector:'Lee inspection desk',source:'Original appointment memo'});
  const article=inspection.article;
  await button(article,'Reschedule inspection').click();
  await article.getByLabel('Revised inspector or desk',{exact:true}).fill('New inspection desk');
  await article.getByLabel('Revised inspection source',{exact:true}).fill('Replacement appointment reference B');
  await article.getByLabel('Reschedule reason',{exact:true}).fill('Assigned another inspector to cover the upper roof.');
  const {event:replacement}=await savedCommand(page,s.base,()=>button(article,'Save rescheduled inspection').click());
  const panel=article.getByRole('region',{name:'Inspection outcome evidence',exact:true});
  const slot=panel.getByRole('combobox',{name:'Outcome appointment revision',exact:true});
  const pdf=await sampleSignedFile(page,fixture,'inspector-report','Synthetic inspection report for the earlier roof appointment.');
  async function save(appointment,result,findings,useDoc){
    await slot.selectOption(appointment.sha256);
    await panel.getByRole('combobox',{name:'Inspection outcome',exact:true}).selectOption(result);
    await panel.getByLabel('Inspection outcome date',{exact:true}).fill(date);
    await panel.getByLabel('Inspection outcome reported by',{exact:true}).fill('Synthetic inspector Sam');
    await panel.getByLabel('Inspection findings',{exact:true}).fill(findings);
    const source=panel.getByRole('combobox',{name:'Inspection evidence source',exact:true});
    if(useDoc){
      await source.selectOption('job_document');
      await panel.getByRole('combobox',{name:'Inspection job document',exact:true}).selectOption(pdf.document.id);
      await panel.getByRole('combobox',{name:'Inspection document version',exact:true}).selectOption(pdf.version.id);
    }else{
      await source.selectOption('external_reference');
      await panel.getByLabel('External evidence reference',{exact:true}).fill('Original inspection desk log 251');
    }
    const {event}=await savedCommand(page,s.base,()=>button(panel,'Save inspection outcome').click());
    assert.equal(event.data.appointment.sha256,appointment.sha256);return event;
  }
  async function retained(){
    const {report}=await readMortgageCase(page,s.checks,s.base);
    assert.equal(report.currentCheck.sha256,s.current.sha256);
    return report.inspections.items.find(i=>i.inspectionId===inspection.id);
  }
  const old=await save(inspection.event,'passed','Lower roof passed during the initial appointment.',true);
  let item=await retained();
  assert.equal(item.status,'scheduled');assert.equal(item.appointments[0].activeOutcome.evidence.sha256,pdf.version.sha256);
  assert.equal(item.appointments[1].activeOutcome??null,null);
  const later=await save(replacement,'conditional','Inspector requested an updated diagram before final sign-off.',false);
  item=await retained();assert.equal(item.status,'completed');
  assert.equal(item.appointments[1].activeOutcome.outcome,'conditional');
  await slot.selectOption(replacement.sha256);
  await button(panel,'Retract inspection outcome').click();
  await panel.getByLabel('Outcome retraction reason',{exact:true}).fill('The replacement inspector reported the wrong draw number.');
  await panel.getByLabel('Outcome retraction source',{exact:true}).fill('Inspector correction C-251');
  const {event:retracted}=await savedCommand(page,s.base,()=>button(panel,'Save inspection outcome retraction').click());
  assert.equal(retracted.data.outcomeSha256,later.sha256);
  item=await retained();
  assert.equal(item.status,'scheduled');assert.equal(item.appointments[0].activeOutcome.outcome,'passed');
  assert.equal(item.appointments[1].activeOutcome??null,null);assert.ok(item.appointments[1].outcomeHistory.length);
  await slot.selectOption(inspection.event.sha256);
  await panel.getByText(pdf.version.sha256,{exact:true}).waitFor();
  await button(s.area,'View mortgage case history').click();await s.area.getByText(old.sha256,{exact:true}).waitFor();
  console.log('P7IP signed-in Chromium attached a private inspector report to a superseded appointment without closing its replacement, recorded and then retracted a separate conditional finding on the current appointment, and retained the exact original report and both outcome histories.');
}
