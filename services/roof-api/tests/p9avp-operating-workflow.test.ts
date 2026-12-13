import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVP Weekly record movement \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkRecordMovement("contract-accepted-to-converted", "accepted", "converted");
});
