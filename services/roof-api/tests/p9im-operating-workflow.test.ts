import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';

import {settlementStartup} from './helpers/settlement-startup.js';import {supplierJobTrace} from '../src/company-start/supplier-trace.js';
test('P9IM traces supplier payment and vendor credit separately without duplicating the cost or cash',async()=>{const db=await setupDatabase();try{const f=await settlementStartup(db),r=await supplierJobTrace(db.pool,f.writer,String(f.job.id));assert.equal(r.rows.length,1);const row=r.rows[0]!;assert.match(row.poNumber!,/^PO-/);assert.equal(row.receipts[0]!.id,f.physical.id);assert.equal(row.bill.payableId,f.bill.id);assert.equal(row.bill.paymentAppliedCents,'5000');assert.equal(row.bill.vendorCreditAppliedCents,'300');assert.equal(row.bill.remainingCents,'150');assert.equal(r.bankClearanceVerified,false);}finally{await db.close();}});