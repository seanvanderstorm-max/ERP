import type {Pool} from 'pg';
import {payableFixture} from './payable-fixture.js';
export async function forecastBillFixture(db:{pool:Pool;owner:Pool},businessDay?:string){
  const p=await payableFixture(db,false,'accrual',false,businessDay);
  const prepareBill=async()=>{const tax=await p.prepareTax(),draft=(await p.createPayable('bill',p.payableData(tax))).result.record;
    const e=await p.acceptPayable(draft.id);return {bill:e.result.record,versionId:e.result.versionId};};
  return {p,prepareBill,jobId:p.job.id,day:p.sourceData.accountingDate,issueId:p.sourceData.issueId};}
