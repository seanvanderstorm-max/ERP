import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVH Weekly record movement \u00b7 Time to authorize a prepared delivery", async () => {
  await checkRecordMovement("delivery-prepared-to-authorized", "prepared", "authorized");
});
