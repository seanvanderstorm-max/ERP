import type {Pool} from 'pg';
import type {invoiceHistoryFixture} from './invoice-collection-history.js';
import {createRecord} from '../../src/commands/receipt.js';
export async function secondEmailJob(db:{pool:Pool},d:Awaited<ReturnType<typeof invoiceHistoryFixture>>){
 const customer=(await createRecord(db.pool,d.writer,{kind:'customers',key:'email-compare-customer',payload:{displayName:'Casey Preview'}})).result.record;
 const property=(await createRecord(db.pool,d.writer,{kind:'properties',key:'email-compare-property',payload:{customerId:customer.id,addressLine1:'40 Synthetic Drive',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,d.writer,{kind:'jobs',key:'email-compare-job',payload:{customerId:customer.id,propertyId:property.id,branchId:d.f.job.branchId,name:'South Ridge repair',number:'EMAIL-SECOND'}})).result.record;
 return {job,customer};
}