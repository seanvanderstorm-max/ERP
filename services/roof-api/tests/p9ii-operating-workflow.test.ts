import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';

import {certifiedStartup} from './helpers/certified-startup.js';import {groupPin} from './helpers/group-reporting-fixture.js';
test('P9II validates individual invoice references against the exact independently certified control',async()=>{const db=await setupDatabase();try{const f=await certifiedStartup(db,false);try{
 const data={certification:groupPin(f.cert),accountCode:'AR',items:[{party:'Example company',reference:'SOURCE-01',kind:'invoice',amountCents:'10500'},{party:'Example company',reference:'CR-1',kind:'credit',amountCents:'500'}],reason:'Checked the balance.'};
 assert.equal((await f.post('prepare_opening_receivables',{...data,items:[data.items[0]]},f.cert)).statusCode,409);
 assert.equal((await f.post('prepare_opening_receivables',{...data,items:[...data.items,data.items[0]]},f.cert)).statusCode,400);
 const e=await f.saveGroup('prepare_opening_receivables',data,f.cert);assert.equal(e.result.supportedCents,'10000');assert.equal(e.data.items.length,2);assert.equal(e.result.certifiedBy,f.reviewer.subject);
 }finally{await f.close();}}finally{await db.close();}});