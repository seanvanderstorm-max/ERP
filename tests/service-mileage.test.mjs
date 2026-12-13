import test from 'node:test';
import assert from 'node:assert/strict';
import {displayMiles,ticketEntryInputs,ticketEntryUnits} from '../src/lib/service-mileage.mjs';

test('mileage is entered in miles and exactly round-trips stored tenths on recovery',()=>{
  const values={startTenths:'12005.1',endTenths:'12008.7',allocatedTenths:'0.8',driver:'Pat'};
  const normalized={startTenths:120051,endTenths:120087,allocatedTenths:8,driver:'Pat'};
  assert.deepEqual(ticketEntryUnits(values),normalized);
  assert.deepEqual(ticketEntryInputs(normalized),values);
  assert.equal(displayMiles(0),'0.0');
  for(const invalid of ['-2','1.05','1e3'])assert.throws(()=>ticketEntryUnits({allocatedTenths:invalid}));
});
