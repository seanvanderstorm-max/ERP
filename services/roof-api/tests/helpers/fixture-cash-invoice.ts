import type {Pool} from 'pg';
import {billingFixture} from './billing-fixture.js';
export async function forecastInvoice(db:{pool:Pool;owner:Pool},businessDay?:string){
 const f=await billingFixture(db,businessDay),basis=await f.prepareBilling(),invoice=(await f.createBilling('invoice',f.invoiceData(basis))).result.record;
 const accepted=await f.acceptBilling(invoice.id);return {f,basis,invoice:accepted.result.record,versionId:accepted.result.versionId,jobId:f.job.id,day:f.day};}

