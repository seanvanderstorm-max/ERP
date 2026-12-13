import test from 'node:test';
import assert from 'node:assert/strict';
import {effectivePriceReport} from '../src/lib/wip-effective-prices.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(1),branchId:id(2),customerId:id(3)},h='a'.repeat(64);
const from='2026-07-30',to='2026-08-01',j='/v1/jobs/'+job.id,pin={id:id(4),revision:1,sha256:h},base={...pin,contractReference:'TX-104',signedDate:'2026-01-01',originalAmountCents:'10000000',apiPath:j+'/signed-base/revisions/1'};
const s={...pin,changeId:id(5),sourceKind:'job_signed_change',reference:'CO-2',jobId:job.id,customerId:job.customerId,baseSha256:h,
  signedDate:'2026-07-05',effectiveDate:to,verifiedAt:'2026-09-14T12:30:00Z',amountCents:'1250000',instrumentSha256:h,apiPath:j+'/wip-workpaper/signed-changes/'+id(5)+'/revisions/1'};
const earlier={cutoff:from,basis:'same_contract',base,assignment:pin,openingCents:'10000000',changeTotalCents:'0',closingCents:'10000000',saved:null};
const later={...earlier,cutoff:to,basis:'assigned',changeTotalCents:'1250000',closingCents:'11250000'};
const motion={before:null,after:s,beforeCents:'0',afterCents:s.amountCents,deltaCents:s.amountCents,key:'first',kind:'entered'};
const comp={from:earlier,to:later,movements:[motion],conflicts:[],claimScope:'available',jobScope:'available',openingDeltaCents:'0',changeDeltaCents:'1250000',closingDeltaCents:'1250000'};
async function report(comparison){return {jobId:job.id,fromDate:from,toDate:to,financialEffect:'none',comparison:{...comparison,sha256:await handoffReportHash(comparison)}};}
test('customer-authorized price changes are recognized on the effective date even if verified later',async()=>{
  assert.ok(await effectivePriceReport(await report(comp),job,from,to));
  assert.equal(await effectivePriceReport(await report({...comp,closingDeltaCents:'0'}),job,from,to),false);
  assert.equal(await effectivePriceReport(await report({...comp,movements:[{...motion,after:{...s,effectiveDate:'2026-09-01'}}]}),job,from,to),false);
});
test('preserves missing opening basis or ambiguous lineage without inventing a change',async()=>{
  const c={...comp,from:{...earlier,basis:'before_contract',base:null,assignment:null,openingCents:null,closingCents:null,changeTotalCents:null},openingDeltaCents:null,closingDeltaCents:null,changeDeltaCents:null};
  assert.ok(await effectivePriceReport(await report(c),job,from,to));
  assert.equal(await effectivePriceReport(await report({...c,closingDeltaCents:'11250000'}),job,from,to),false);
  assert.ok(await effectivePriceReport(await report({...comp,conflicts:[{cutoff:to,reason:'Ambiguous signed lineage',sources:[s]}],movements:[],closingDeltaCents:null,changeDeltaCents:null}),job,from,to));
});
