import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {billingCommand} from '../src/billing/service.js';
import {nativeInvoice,nativeInvoiceRows} from '../src/claim-collections/collection-native-invoices.js';
import {withScope} from '../src/db/scope.js';
import {billingFixture} from './helpers/billing-fixture.js';
import {setupDatabase} from './helpers/database.js';

test('unpaid accepted invoices are selectable on their job and later revisions preserve the original evidence',async()=>{
  const db=await setupDatabase();
  try{
    const f=await billingFixture(db),basis=await f.prepareBilling();
    const originalData=f.invoiceData(basis,'UNPAID-ROOF-1','12000','600');
    const first=(await f.createBilling('invoice',originalData,'unpaid-first')).result.record;
    const firstVersion=(await f.acceptBilling(first.id)).result.versionId;
    const second=(await f.createBilling('invoice',f.invoiceData(basis,'UNPAID-ROOF-2','20000','400'),'unpaid-second')).result.record;
    await f.acceptBilling(second.id);
    const pin={kind:'roofus',invoiceId:first.id,invoiceVersionId:firstVersion};
    const read=(fresh:boolean)=>withScope(db.pool,f.writer,c=>nativeInvoice(c,f.job,pin,fresh),true);
    const saved=await read(true);
    assert.deepEqual(saved.source,pin);
    assert.equal(saved.invoiceReference,'UNPAID-ROOF-1');
    assert.equal(saved.invoiceCents,'12600');
    assert.equal(saved.invoiceDate,f.day);
    assert.equal(saved.sourceStatus,'accepted_preparation');
    await withScope(db.pool,f.writer,async c=>{
      const cash=await c.query("SELECT count(*)::int AS n FROM roof_ops.cash_record WHERE kind IN ('receipt','application')");
      assert.equal(cash.rows[0].n,0);
      const page1=await nativeInvoiceRows(c,f.job,null,1),page2=await nativeInvoiceRows(c,f.job,page1[0]!.source.invoiceId,1);
      assert.deepEqual([page1[0]!.source.invoiceId,page2[0]!.source.invoiceId],[first.id,second.id].sort());
      assert.deepEqual(await nativeInvoiceRows(c,f.job,page2[0]!.source.invoiceId,1),[]);
      assert.deepEqual(await nativeInvoiceRows(c,{...f.job,branchId:randomUUID()},null,10),[]);
      await assert.rejects(nativeInvoice(c,{...f.job,customerId:randomUUID()},pin,true),{status:409});
      await assert.rejects(nativeInvoice(c,f.job,{...pin,invoiceVersionId:randomUUID()},true),{status:409});
    },true);
    await billingCommand(db.pool,f.writer,'revise',{reason:'Add corrected invoice wording'},'unpaid-revise',first.id,3);
    await assert.rejects(read(true),{status:409});
    assert.deepEqual(await read(false),saved);
    await billingCommand(db.pool,f.writer,'update',{data:{...originalData,terms:'Corrected invoice terms'}},'unpaid-update',first.id,4);
    const corrected=(await f.acceptBilling(first.id,5,'unpaid-independent')).result.versionId;
    await withScope(db.pool,f.writer,async c=>{
      const rows=await nativeInvoiceRows(c,f.job,null,10);
      assert.equal(rows.find(r=>r.source.invoiceId===first.id)?.source.invoiceVersionId,corrected);
    },true);
    assert.deepEqual(await read(false),saved);
    await withScope(db.owner,f.writer,c=>c.query(`UPDATE roof_ops.billing_version SET snapshot=jsonb_set(snapshot,'{data,reference}','"changed"') WHERE id=$1`,[firstVersion]));
    await assert.rejects(read(false),{status:503});
  }finally{await db.close();}
});
