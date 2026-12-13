import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVR Weekly record movement \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkRecordMovement("contract-accepted-open", "accepted", null);
});
