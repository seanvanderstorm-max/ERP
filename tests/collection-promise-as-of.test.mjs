import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
import {applyThrough,dateQuery,validPromiseAsOf,verifiedPromiseAsOf,verifiedPromiseDatePage} from '../src/lib/collection-promise-as-of.mjs';

const promiseId=randomUUID(),job={id:randomUUID()},pin=n=>({id:randomUUID(),revision:n,sha256:String(n).repeat(64)}),through=pin(1);
const source={kind:'external',sourceSystem:'QuickBooks',accountReference:'TX',invoiceReference:'V-18',invoiceDate:'2026-10-28',invoiceCents:'75000'},
  invoice={source,sourceId:randomUUID(),review:pin(2),...source,balanceAsOf:'2026-10-31',sourceStatus:'externally_recorded'};
const payer={payerIndex:0,payerRole:'other',payerName:'Commercial owner',assignedCents:'75000',outstandingCents:'55000'};
const terms={event:through,actor:'Office staff',createdAt:'2026-11-10T13:00:00Z',promisedBy:'Commercial owner',promisedCents:'15000',promiseDate:'2026-10-31',expectedDate:'2026-11-01',sourceKind:'written',sourceReference:'Letter 2A',evidence:null};
async function entry(change={}){
  const facts={format:'roofus-promise-as-of-v1',timeZone:'America/Chicago',jobId:job.id,promiseId,asOfDate:'2026-11-03',basis:'source_dates',invoice,payer,terms,status:'overdue',
    promisedCents:'15000',matchedCents:'0',remainingCents:'15000',excessMatchedCents:'0',overdueDays:2,matches:[],financialEffect:'none',...change};
  return {report:{...facts,sha256:await handoffReportHash(facts)},through,latest:through};
}
test('due today is distinct from a later unpaid promise across the fall time change',async()=>{
  const request={id:promiseId,date:'2026-11-03',basis:'source_dates'},late=await entry();
  assert.equal(await verifiedPromiseAsOf(late,job,request),true);
  const due=await entry({asOfDate:'2026-11-01',status:'due_today',overdueDays:0});
  assert.equal(validPromiseAsOf(due,job,{...request,date:due.report.asOfDate}),true);
  const bad={...late,report:{...late.report,overdueDays:3}};
  assert.equal(validPromiseAsOf(bad,job,request),false);
  assert.throws(()=>dateQuery('2026-11-09','source_dates','2026-11-08'));
});
test('recording cutoff permits an unknown historical position and verifies the exact retained digest',async()=>{
  const r=await entry({basis:'recorded_by_day',invoice:null,payer:null,terms:null,status:'not_yet_recorded',promisedCents:null,remainingCents:'0',overdueDays:0});
  const req={id:promiseId,date:r.report.asOfDate,basis:'recorded_by_day',pin:through};
  assert.equal(await verifiedPromiseAsOf(r,job,req),true);
  const tamper=await entry();tamper.report.terms={...terms,sourceReference:'Other letter'};
  assert.equal(await verifiedPromiseAsOf(tamper,job,{...req,basis:'source_dates'}),false);
  assert.equal(validPromiseAsOf(r,job,{...req,pin:pin(2)}),false);
  const q=applyThrough(dateQuery(req.date,req.basis,'2026-11-08'),String(through.revision),through.sha256);assert.equal(q.get('throughSha256'),through.sha256);
  assert.throws(()=>applyThrough(q,'2','bad'));
});
test('matched excess, exact historical cutoff and a paged job filter retain their independent meaning',async()=>{
  const latest=pin(3),matchPin=pin(2),matched={match:matchPin,terms:terms.event,amountCents:'16000',applicationDate:'2026-11-01',effectiveDate:'2026-11-01',sourceStatus:'externally_recorded'};
  const e=await entry({matchedCents:'16000',excessMatchedCents:'1000',matches:[matched],remainingCents:'0',overdueDays:0,status:'fulfilled'});e.through=matchPin;e.latest=latest;
  const req={date:e.report.asOfDate,basis:'source_dates',status:'fulfilled'};
  assert.equal(await verifiedPromiseDatePage({asOfDate:req.date,basis:req.basis,status:req.status,items:[e],nextAfterId:promiseId},job,req,null),true);
  assert.equal(validPromiseAsOf({...e,report:{...e.report,excessMatchedCents:'0'}},job,req),false);
});
