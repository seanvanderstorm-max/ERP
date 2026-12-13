import {randomUUID} from 'node:crypto';
import {bankReviewCommand} from '../../src/bank-reviews/service.js';
import {bankReviewFixture} from './bank-review-fixture.js';
import {cashFixture,cashPin} from './cash-planning-fixture.js';
import type {V} from '../../src/cash-forecasts/model.js';

type CashFixture=Awaited<ReturnType<typeof cashFixture>>;
export async function cashBankWeek(f:CashFixture){
  const bank=await bankReviewFixture(f.db),startsOn='2026-01-05',endsOn='2026-01-11',key='forecast-'+randomUUID();
  const csv=await bank.csv([{externalId:'customer',date:'2026-01-06',amountCents:'55000'},
    {externalId:'vendor',date:'2026-01-08',amountCents:'-37500'}],key+'-csv');
  const statement=(await bank.createBank('import',bank.importData(csv,{startsOn,endsOn,openingCents:'100000',
    closingCents:'117500',statementReference:key}),key+'-stmt')).result.record;
  const savedStatement=await bank.approveBank(statement.id,1,key+'-stmt');
  const recon=(await bank.createBank('reconciliation',bank.reconciliationData({id:statement.id,versionId:savedStatement.result.versionId},
    {bookOpeningCents:'100000'}),key+'-compare')).result.record;
  const savedRecon=await bank.approveBank(recon.id,1,key+'-compare');
  const record=(await bank.createReview(bank.reviewData({id:recon.id,versionId:savedRecon.result.versionId}),key+'-review')).result.record;
  await bankReviewCommand(f.db.pool,bank.writer,'update',{data:{...record.data,
    dispositions:bank.dispositionsFor(record,endsOn)}},key+'-classify',record.id,record.revision);
  const accepted=await bank.approveReview(record.id,record.revision+1,key+'-review');
  const bankReview={id:record.id,versionId:accepted.result.versionId,sha256:(await bank.getReview(record.id)).sha256};
  return {bankReview,statementId:statement.id,reconciliationId:recon.id,sourceDocument:csv.ref};
}
export async function cashDocumentActual(f:CashFixture,head:V,statement:V,prior?:V){
  const values={weekStart:'2026-01-05',sourceKind:'private_statement',statement,openingCents:'100000',outflowCents:'37500',
    inflowCents:prior?'55500':'55000',closingCents:prior?'118000':'117500',reason:'Summed the dated entries from the statement.',
    ...(prior?{supersedes:cashPin(prior)}:{})};
  const observed=await f.saveCash('record_weekly_actual',values,head);
  const actual=await f.saveCash('approve_weekly_actual',{observation:cashPin(observed),reason:'Independently balanced all statement totals.'},observed,'reviewer');
  return {observed,actual,values};
}
