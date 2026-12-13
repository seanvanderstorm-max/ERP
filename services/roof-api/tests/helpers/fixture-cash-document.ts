import {randomUUID} from 'node:crypto';
import {createRecord} from '../../src/commands/receipt.js';
import {uploadDocument} from '../../src/documents/service.js';
import {receiptPng,receiptScanner} from './material-receipt-fixture.js';
import type {cashFixture} from './cash-planning-fixture.js';
export async function forecastDocument(f:Awaited<ReturnType<typeof cashFixture>>){
 const r=async(kind:'customers'|'properties'|'jobs',payload:any)=>(await createRecord(f.db.pool,f.admin,{kind,key:randomUUID(),payload})).result.record;
 const customer=await r('customers',{displayName:'Texas cash planning '+randomUUID()}),property=await r('properties',{customerId:customer.id,addressLine1:'100 Test Lane',city:'Fort Worth',stateCode:'TX',postalCode:'76101'});
 const job=await r('jobs',{customerId:customer.id,propertyId:property.id,branchId:f.admin.branchIds[0],number:'F-'+randomUUID().slice(0,8),name:'Planning evidence file'});
 const file=(await uploadDocument(f.db.pool,f.admin,{jobId:job.id,key:randomUUID(),filename:'planning-evidence.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner})).result;
 const pin={jobId:job.id,documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256};
 return {...pin,label:file.version.filename,pin,jobName:job.name};
}
