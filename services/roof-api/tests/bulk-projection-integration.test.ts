import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,branchAId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {bulkImportMapped} from '../src/bulk-import/service.js';
import {reviewReceiptOverlaps} from '../src/bulk-import/receipt-overlap.js';
import {withScope} from '../src/db/scope.js';
import {createRecord} from '../src/commands/receipt.js';

test('projected receipt scan agrees with independent exact-ID visibility reference',async()=>{
 const db=await setupDatabase();try{
  const membership=await provisionMembership(db.owner,{issuer:'https://projection-parity.invalid',subject:'synthetic',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'test',reason:'Synthetic projection parity'});
  const ctx={...tenantAWriter,subject:membership.id,branchIds:[branchAId],grants:[...operatingGrants]};
  const rows=[{sourceId:' 001 ',record:{displayName:'Alpha'}},{sourceId:'001',record:{displayName:'Beta'}},{sourceId:'é',record:{displayName:'Gamma'}},{sourceId:'e\u0301',record:{displayName:'Delta'}}];
  const created=await bulkImportMapped(db.pool,ctx,{kind:'customers',fileSha256:'a'.repeat(64),chunkIndex:0,rows});
  const disabled=created.mappings![1]!.destinationId;
  await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[disabled]));
  // This deliberately uses only the originally submitted IDs and known active
  // targets, rather than the new projection helper, as the expected reference.
  const candidates=[' 001 ','001','é','e\u0301','missing'];
  const expected=new Set([' 001 ','é','e\u0301']);
  const review=await reviewReceiptOverlaps(db.pool,ctx,{kind:'customers',sourceIds:candidates});
  assert.deepEqual(review.results.map(r=>r.status),candidates.map(id=>expected.has(id)?'possible_match':'no_visible_match'));
 }finally{await db.close();}
});

test('mapped receipt history beyond 5,000 rows is fully validated through a late match',async()=>{
 const db=await setupDatabase();try{
  const membership=await provisionMembership(db.owner,{issuer:'https://projection-load.invalid',subject:'synthetic-load',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'test',reason:'Synthetic mapped history scan'});
  const ctx={...tenantAWriter,subject:membership.id,branchIds:[branchAId],grants:[...operatingGrants]};
  const target=(await createRecord(db.pool,ctx,{kind:'customers',key:'mapped-load-target',payload:{displayName:'Synthetic'}})).result.record.id;
  await withScope(db.owner,ctx,c=>c.query(`INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response)
   SELECT $1,$2,'__roofus_bulk_import_v1__','bulk-import-v1:customers',lpad(n::text,6,'0'),$3,
   jsonb_build_object('accepted',1,'mappings',jsonb_build_array(jsonb_build_object('sourceId','mapped-'||lpad(n::text,6,'0'),'destinationId',$4::text)))
   FROM generate_series(1,6000) n`,[ctx.tenantId,ctx.entityId,'1'.repeat(64),target]));
  const review=await reviewReceiptOverlaps(db.pool,ctx,{kind:'customers',sourceIds:['mapped-006000','not-present']});
  assert.deepEqual(review.results.map(r=>r.status),['possible_match','no_visible_match']);
 }finally{await db.close();}
});
