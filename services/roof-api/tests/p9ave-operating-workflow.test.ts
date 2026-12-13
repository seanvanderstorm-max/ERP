import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVE Weekly record movement \u00b7 Completed inspections reopened", async () => {
  await checkRecordMovement("inspection-completed-to-in-progress", "completed", "in_progress");
});
