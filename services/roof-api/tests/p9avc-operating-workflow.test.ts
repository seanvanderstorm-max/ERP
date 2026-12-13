import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVC Weekly record movement \u00b7 Time from scheduling to first inspection work", async () => {
  await checkRecordMovement("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
