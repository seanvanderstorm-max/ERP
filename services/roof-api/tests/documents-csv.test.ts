import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {uploadDocument,downloadDocument,MAX_CSV_DOCUMENT_BYTES} from '../src/documents/service.js';
import {ApiError} from '../src/domain/errors.js';

const ctx={...tenantAWriter,grants:[...tenantAWriter.grants,'documents:read','documents:upload']};
const csv=Buffer.from('external_id,posted_date,description,amount_cents\r\nOBS-1,2026-10-10,"Deposit, customer",500\r\n');
const valid={jobId:'00000000-0000-4000-8000-000000000001',key:'private-csv',filename:'bank activity.csv',mediaType:'text/csv',bytes:csv};

test('CSV upload validates fatal UTF-8, controls, extension and 1 MiB bound before storage or scanning',async()=>{
 let scanned=false;
 const scanner={name:'csv-validation-test',async scan(){scanned=true;return 'clean' as const;}};
 for(const bad of [
  {...valid,bytes:Buffer.from([0xc3,0x28])},
  {...valid,bytes:Buffer.from('a,b\nc,\0')},
  {...valid,bytes:Buffer.from('a,b\nc,\t')},
  {...valid,bytes:Buffer.from('a,b\nc,\u0085')},
  {...valid,bytes:Buffer.alloc(0)},
  {...valid,bytes:Buffer.alloc(MAX_CSV_DOCUMENT_BYTES+1,65)},
  {...valid,filename:'statement.pdf'},
  {...valid,filename:'statement.csv.html'},
  {...valid,mediaType:'text/plain'},
 ])await assert.rejects(uploadDocument({} as Pool,ctx,bad,{scanner}),e=>e instanceof ApiError&&[400,413,415,422].includes(e.status));
 assert.equal(scanned,false);
});

test('private CSV retains exact bytes, scan quarantine/rejection, clean-download integrity and tenant scope',async()=>{
 const db=await setupDatabase();
 try{
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'csv-customer',payload:{displayName:'Synthetic bank evidence customer'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'csv-property',payload:{customerId:customer.id,addressLine1:'1 Synthetic CSV',city:'Austin',stateCode:'TX',postalCode:'00750'}})).result.record;
  const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'csv-job',payload:{customerId:customer.id,propertyId:property.id,branchId:ctx.branchIds[0]!,number:'CSV-1',name:'Synthetic bank evidence job'}})).result.record;
  const input={...valid,jobId:job.id},quarantine=await uploadDocument(db.pool,ctx,input);
  assert.equal(quarantine.result.version.scanState,'quarantined');assert.equal(quarantine.result.version.mediaType,'text/csv');
  await assert.rejects(downloadDocument(db.pool,ctx,job.id,quarantine.result.document.id,quarantine.result.version.id),e=>e instanceof ApiError&&e.status===409);
  let scans=0;
  const scanner={name:'controlled-private-csv-test',async scan(bytes:Buffer,mediaType:string){scans++;assert.deepEqual(bytes,csv);assert.equal(mediaType,'text/csv');return 'clean' as const;}};
  const clean=await uploadDocument(db.pool,ctx,{...input,key:'csv-clean'},{scanner});
  assert.equal(scans,1);assert.equal(clean.result.version.scanState,'clean');assert.equal(clean.result.version.sha256,createHash('sha256').update(csv).digest('hex'));
  const replay=await uploadDocument(db.pool,ctx,{...input,key:'csv-clean'},{scanner});assert.equal(replay.replayed,true);assert.equal(scans,1);
  assert.deepEqual((await downloadDocument(db.pool,ctx,job.id,clean.result.document.id,clean.result.version.id)).bytes,csv);
  await assert.rejects(downloadDocument(db.pool,{...tenantBWriter,grants:ctx.grants},job.id,clean.result.document.id,clean.result.version.id),e=>e instanceof ApiError&&e.status===404);
  assert.equal((await withScope(db.pool,{...tenantBWriter,grants:ctx.grants},c=>c.query('SELECT id FROM roof_ops.document_content'))).rowCount,0);
  const rejected=await uploadDocument(db.pool,ctx,{...input,key:'csv-rejected'},{scanner:{name:'controlled-csv-rejection',scan:async()=> 'rejected' as const}});
  await assert.rejects(downloadDocument(db.pool,ctx,job.id,rejected.result.document.id,rejected.result.version.id),e=>e instanceof ApiError&&e.status===409);
  const unavailable=await uploadDocument(db.pool,ctx,{...input,key:'csv-scan-unavailable'},{scanner:{name:'controlled-csv-outage',async scan(){throw Error('synthetic scanner failure');}}});
  assert.equal(unavailable.result.version.scanState,'quarantined');
 }finally{await db.close();}
});
