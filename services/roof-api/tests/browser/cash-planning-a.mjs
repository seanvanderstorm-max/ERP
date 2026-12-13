import assert from 'node:assert/strict';
import {act,base,choosePlan,expectWeeks,openingDates,read} from './cash-planning-driver.mjs';
import {billingFixture} from '../../dist/tests/helpers/billing-fixture.js';
import {uploadDocument} from '../../dist/src/documents/service.js';
import {receiptPng,receiptScanner} from '../../dist/tests/helpers/material-receipt-fixture.js';

export async function verify({db,login}){
  const {job}=await billingFixture(db);
  const controller=await login('preparer'),{startOn,observedOn}=openingDates();
  assert.equal((await read(controller)).items.length,0);
  const initial={title:'Texas opening cash',startOn,observedOn,openingCents:'0',accountReference:'Fort Worth operating cash',
    evidenceKind:'new_company_zero',evidence:null,reason:'New business, no funds received as of the opening cutoff.'};
  const proposed=await act(controller,'propose_opening',initial);
  assert.equal((await read(controller,base+'/'+proposed.planId)).plan.status,'pending');
  await act(controller,'approve_opening',{reason:'Attempted approval by opening preparer.'},{status:409});
  const reviewer=await login('reviewer');await choosePlan(reviewer,proposed.planId);
  const accepted=await act(reviewer,'approve_opening',{reason:'Confirmed the zero-dollar opening at the stated cutoff.'});
  assert.equal(accepted.planId,proposed.planId);assert.equal(accepted.revision,proposed.revision+1);
  const saved=await expectWeeks(reviewer,accepted.planId,startOn,'0');assert.equal(saved.plan.status,'active');
  await reviewer.page.reload();
  await reviewer.page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Cash forecast',exact:true}).click();
  await choosePlan(reviewer,accepted.planId);await expectWeeks(reviewer,accepted.planId,startOn,'0');
  const restricted=await login('limited-accountant',{branchIds:[controller.ctx.branchIds[0]],open:false});
  const denied=await restricted.page.request.get(new URL(base+'/'+accepted.planId,restricted.origin).href);
  assert.equal(denied.status(),403);assert.ok(!(await denied.text()).includes(initial.accountReference));
  const {result}=await uploadDocument(db.pool,controller.ctx,{jobId:job.id,key:'cash-opening-observation',filename:'operating-account-opening.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner});
  const evidence={jobId:job.id,documentId:result.document.id,versionId:result.version.id,sha256:result.version.sha256};
  const bank=await act(controller,'propose_opening',{...initial,title:'Documented opening cash',openingCents:'123456',evidenceKind:'private_document',evidence,reason:'Observed the closing balance on the retained operating statement.'});
  assert.deepEqual(bank.data.evidence,evidence);
  const statementReviewer=await login('statement-reviewer');await choosePlan(statementReviewer,bank.planId);
  await act(statementReviewer,'approve_opening',{reason:'Matched the retained bank statement edition.'});
  await expectWeeks(statementReviewer,bank.planId,startOn,'123456');
  return 'verified a new-company zero and a documented $1,234.56 opening across thirteen weeks, rejected self-approval, reopened the independently reviewed plan, and denied a partial-branch reader.';
}
