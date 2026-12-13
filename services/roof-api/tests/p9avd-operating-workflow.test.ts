import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVD Weekly record movement \u00b7 Time from first field findings to completion", async () => {
  await checkRecordMovement("inspection-in-progress-to-completed", "in_progress", "completed");
});
