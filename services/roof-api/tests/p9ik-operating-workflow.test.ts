import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';

import {certifiedStartup} from './helpers/certified-startup.js';import {groupPin} from './helpers/group-reporting-fixture.js';
test('P9IK reconciles two bank accounts and replaces an account review without double counting',async()=>{const db=await setupDatabase();try{const f=await certifiedStartup(db,false);try{
 const action='reconcile_opening_bank',base={certification:groupPin(f.cert),bankReference:'Operating 0010',accountCode:'BANK1',statementReference:'March 31 bank statement',statementDollars:'70.00',items:[{reference:'D-1',kind:'deposit_in_transit',amountCents:'1500'},{reference:'C-7',kind:'outstanding_check',amountCents:'500'}],reason:'Checked.'};
 assert.equal((await f.post(action,{...base,statementDollars:'70.01'},f.cert)).statusCode,409);const a=await f.saveGroup(action,base,f.cert);assert.equal(a.result.adjustedBankCents,'8000');
 const b={...base,accountCode:'BANK2',statementDollars:'20',items:[]};assert.equal((await f.post(action,b,a)).statusCode,409);const second=await f.saveGroup(action,{...b,bankReference:'Reserve 0011'},a);
 const repeat=await f.saveGroup(action,base,second);assert.equal(repeat.result.reconciledAccounts,2);assert.equal(repeat.result.reconciledBookCents,'10000');
 }finally{await f.close();}}finally{await db.close();}});