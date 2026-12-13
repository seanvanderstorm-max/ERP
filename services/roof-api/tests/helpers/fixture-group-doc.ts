import {randomUUID} from 'node:crypto';
import {createRecord} from '../../src/commands/receipt.js';
import {uploadDocument} from '../../src/documents/service.js';
import {receiptScanner} from './material-receipt-fixture.js';
import type {RequestContext} from '../../src/auth/context.js';
import type {Pool} from 'pg';
export async function groupDocument(pool:Pool,ctx:RequestContext,reference:string,contents:string){
 const create=async(kind:'customers'|'properties'|'jobs',payload:Record<string,any>)=>(await createRecord(pool,ctx,{kind,key:randomUUID(),payload})).result.record;
 const customer=await create('customers',{displayName:'Synthetic group documentation'});
 const property=await create('properties',{customerId:customer.id,addressLine1:'591 Test Roofing Way',city:'Austin',stateCode:'TX',postalCode:'78701'});
 const job=await create('jobs',{customerId:customer.id,propertyId:property.id,branchId:ctx.branchIds[0],name:'Controller source '+reference,number:'GR-'+randomUUID().slice(0,10)});
 const file=(await uploadDocument(pool,ctx,{jobId:job.id,key:randomUUID(),filename:reference+'.csv',mediaType:'text/csv',bytes:Buffer.from(contents)},{scanner:receiptScanner})).result;
 return {jobId:job.id,documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256};}
