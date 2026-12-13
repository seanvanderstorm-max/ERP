import {test} from 'node:test';
import assert from 'node:assert/strict';
import {jobBudgetActuals,comparedCost} from '../src/job-costs/budget-actuals.js';
import {setupDatabase} from './helpers/database.js';
import {costFixture} from './helpers/cost-fixture.js';
import {forecastFixture} from './helpers/wip-forecast-detail.js';
import {wipSaved} from './helpers/wip-workpaper.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {randomUUID} from 'node:crypto';
import {crmCommand} from '../src/crm/service.js';
import {inspectionCommand} from '../src/inspections/service.js';
import {estimateCommand} from '../src/estimates/service.js';
import {costCommand} from '../src/job-costs/service.js';
import {uploadDocument} from '../src/documents/service.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {receiptPng,receiptScanner} from './helpers/material-receipt-fixture.js';
import {assembly,costLine,explicitTax} from './helpers/estimate-data.js';

test('P9CH job cost comparison retains independently accepted budget, excludes draft reviews and preserves a missing actual',async()=>{
  const db=await setupDatabase();
  try{
    const cutoff='2025-12-31',f=await costFixture(db,cutoff);
    const who=await provisionMembership(db.owner,{issuer:'https://job-costs.example.test',subject:'finance-controller',
      tenantId:f.writer.tenantId,entityId:f.writer.entityId,branchIds:[...f.writer.branchIds],grants:[...operatingGrants],
      operator:'fixture',reason:'Read the accepted cost budget and documented actuals.'});
    const ctx={...f.writer,subject:who.id,grants:[...operatingGrants]};
    const get=async(cut:string)=>(await jobBudgetActuals(db.pool,ctx,{cutoff:cut,limit:'100'})).items.find(x=>x.jobId===f.job.id)!;
    const variance=(await f.createCost('variance',f.varianceData)).result.record;
    assert.equal((await get(cutoff)).budgetStatus,'missing');
    await f.acceptCost(variance.id);
    const accepted=await get(cutoff);
    assert.equal(accepted.budgetCents,variance.packet.calculation.currentBudgetCents);
    assert.deepEqual([accepted.actualCents,accepted.varianceCents],[null,null]);
    assert.equal((await get('2025-12-30')).budgetCents,null);
    assert.equal(comparedCost('1000','0'),'-1000');assert.equal(comparedCost('0','120'),'120');
    await assert.rejects(jobBudgetActuals(db.pool,{...ctx,grants:ctx.grants.filter(g=>g!=='cost:read')},{cutoff}),{code:'FORBIDDEN'});
  }finally{await db.close();}
});
test('P9CH job cost comparison shows the gross documented actual from the exact job cutoff independent of commitments or remaining estimates',async()=>{
  const f=await forecastFixture();
  try{
    const ev=wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),{labor:{remainingEstimateCents:'31000',eligibleRemainingEstimateCents:'31000',basis:'Remaining labor for the roof.'}})));
    const res=await f.app.inject({url:'/v1/job-costs/budget-actuals?cutoff='+f.cutoff+'&limit=100',headers:{authorization:'writer'}});
    assert.equal(res.statusCode,200,res.body);
    const entry=res.json().items.find((x:{jobId:string})=>x.jobId===f.job.id);
    assert.equal(entry.actualSource.sha256,ev.sha256);assert.equal(entry.actualCents,ev.totals.actualCents);
    assert.equal(entry.budgetCents,null);assert.equal(entry.varianceCents,null);assert.equal(res.json().financialEffect,'none');
    const db=f.db.pool,target=f.job;
    const lead=(await crmCommand(db,f.writer,'create',{title:'WIP roofing budget',source:'Referral',branchId:target.branchId,
      customerId:target.customerId,propertyId:target.propertyId,ownerId:f.writer.subject,stageCode:'qualified',qualificationNote:'Inspect this job.'},randomUUID())).result.record;
    const inspection=(await inspectionCommand(db,f.writer,'create',{leadId:lead.id,inspectorId:f.writer.subject,title:'Job roof inspection',
      scheduledAt:'2025-01-20T15:00:00Z',timeZone:'America/Chicago'},randomUUID())).result.record;
    const answers=Object.fromEntries(inspection.checklistSnapshot.items.map((i:{key:string})=>[i.key,{state:'observed',note:'Documented site visit.'}]));
    const findings={roofCovering:'asphalt_shingle',condition:'fair',observations:'Observed roof conditions',customerStatements:'Owner accompanied inspector',
      accessNotes:'Accessible roof',measurementNotes:'Documented site takeoff',measurements:[]};
    await inspectionCommand(db,f.writer,'update',{observedDate:'2025-01-20',findings,answers},randomUUID(),inspection.id,1);
    await inspectionCommand(db,f.writer,'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Ready for estimating'},randomUUID(),inspection.id,2);
    const estimate=(await estimateCommand(db,f.writer,'create',{title:'Budget for WIP roof',inspectionId:inspection.id,sourceRevision:3,
      commercial:{assemblies:assembly([costLine()]),discount:'0',taxPolicy:explicitTax}},randomUUID())).result.record;
    await estimateCommand(db,f.writer,'submit',{reason:'Controller review'},randomUUID(),estimate.id,1);
    const approved=(await estimateCommand(db,f.reviewer,'approve',{notes:'Budget approved',acknowledgeLoss:false},randomUUID(),estimate.id,2)).result;
    const document=(await uploadDocument(db,f.writer,{jobId:target.id,key:randomUUID(),filename:'budget.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner})).result;
    const data={title:'Accepted cumulative job variance',budgetVersionId:approved.versionId,asOf:f.cutoff,
      reconciliation:'Approved original estimate selected for this job and this cutoff.',documents:[{documentId:document.document.id,versionId:document.version.id}]};
    const prepared=(await costCommand(db,f.writer,'create',{kind:'variance',jobId:target.id,data},randomUUID())).result.record;
    const submitted=(await costCommand(db,f.writer,'submit',{reason:'Verify original estimate and cutoff.'},randomUUID(),prepared.id,1)).result.record;
    await costCommand(db,f.reviewer,'accept',{reason:'Verified the budget and its source.',sha256:proposalHash(submitted)},randomUUID(),prepared.id,2);
    const both=(await jobBudgetActuals(db,f.writer,{cutoff:f.cutoff,limit:'100'})).items.find(x=>x.jobId===target.id)!;
    assert.equal(both.budgetCents,prepared.packet.calculation.currentBudgetCents);assert.equal(both.actualCents,ev.totals.actualCents);
    assert.equal(both.varianceCents,String(BigInt(ev.totals.actualCents)-BigInt(prepared.packet.calculation.currentBudgetCents)));
  }finally{await f.close();}
});
