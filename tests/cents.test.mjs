import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toCents,dollars} from '../src/lib/cents.mjs';
test('dollars become exact cents and never round',()=>{
 assert.equal(toCents('1400.00'),'140000');assert.equal(toCents('0.07'),'7');assert.equal(toCents('12.5'),'1250');assert.equal(toCents('12'),'1200');assert.equal(toCents(' 5.10 '),'510');
 for(const bad of ['','abc','1.005','1,400.00','-5','1e3','0','0.00','.5','5.','$5','12345678901234'])assert.equal(toCents(bad),null,bad);
 assert.equal(toCents('-12.34',{signed:true}),'-1234');assert.equal(toCents('0.00',{signed:true}),'0');assert.equal(toCents('-0.00',{signed:true}),'0');assert.equal(toCents('--1',{signed:true}),null);
 assert.equal(toCents('9999999999999.99'),'999999999999999');});
test('cents render as dollars and round-trip',()=>{for(const c of ['0','7','1250','140000','-1234','999999999999999'])assert.equal(toCents(dollars(c),{signed:true}),c==='0'?'0':c);assert.equal(dollars('-5'),'-0.05');assert.equal(dollars(undefined),'0.00');});
