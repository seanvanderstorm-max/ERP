import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dollarsToCents,centsToDollars} from '../src/lib/supplement-format.mjs';

test('supplement currency conversion preserves exact cents even above the safe integer range',()=>{
  for(const [dollars,cents] of [['0','0'],['0.01','1'],['0012.3','1230'],['9007199254740993.45','900719925474099345']]){
    assert.equal(dollarsToCents(dollars),cents);
    assert.equal(dollarsToCents(centsToDollars(cents)),cents);
  }
});
test('rejects ambiguous input and noncanonical stored amounts',()=>{
  for(const value of ['', '-1', '1.234', '1e3', '.50', '2.', ' 1'])assert.throws(()=>dollarsToCents(value));
  for(const value of ['01','-1','1.00',null,1])assert.throws(()=>centsToDollars(value));
});
