import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVF Weekly record movement \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkRecordMovement("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
