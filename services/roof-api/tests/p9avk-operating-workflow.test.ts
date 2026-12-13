import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVK Weekly record movement \u00b7 Time from proposal view to signature", async () => {
  await checkRecordMovement("delivery-viewed-to-executed", "viewed", "executed");
});
