import type {Pool} from 'pg';
import {fieldFixture} from './field-fixture.js';
import {receiptPng,receiptScanner} from './material-receipt-fixture.js';
import {uploadDocument} from '../../src/documents/service.js';
import {randomUUID} from 'node:crypto';
export async function documentReviewFixture(db:{owner:Pool;pool:Pool}){
 const f=await fieldFixture(db);
 const put=async(name:string,options:Parameters<typeof uploadDocument>[3]={},extra:Record<string,any>={})=>(await uploadDocument(db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:name,mediaType:'image/png',bytes:receiptPng,...extra},options)).result;
 const quarantine=await put('pending-roof-photo.png'),clean=await put('approved-roof-photo.png',{scanner:receiptScanner});
 return {...f,put,quarantine,clean};
}