import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVG Weekly record movement \u00b7 Inspections with unfinished findings", async () => {
  await checkRecordMovement("inspection-in-progress-open", "in_progress", null);
});
