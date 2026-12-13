import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJV Weekly record summary \u00b7 Inspections with unfinished findings", async () => {
  await checkWeeklyRecordSummary("inspection-in-progress-open", "in_progress", null);
});
