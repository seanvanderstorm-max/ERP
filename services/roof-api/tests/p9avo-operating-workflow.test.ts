import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVO Weekly record movement \u00b7 Time to accept a recorded contract", async () => {
  await checkRecordMovement("contract-recorded-to-accepted", "recorded", "accepted");
});
