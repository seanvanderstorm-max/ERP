import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVQ Weekly record movement \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkRecordMovement("contract-recorded-open", "recorded", null);
});
