import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJT Weekly record summary \u00b7 Completed inspections reopened", async () => {
  await checkWeeklyRecordSummary("inspection-completed-to-in-progress", "completed", "in_progress");
});
