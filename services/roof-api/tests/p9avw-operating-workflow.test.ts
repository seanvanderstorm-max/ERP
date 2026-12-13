import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVW Weekly record movement \u00b7 Unrecovered takeoff failures", async () => {
  await checkRecordMovement("takeoff-failed-open", "failed", null);
});
