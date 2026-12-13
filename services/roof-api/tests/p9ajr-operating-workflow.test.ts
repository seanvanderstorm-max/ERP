import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJR Weekly record summary \u00b7 Time from scheduling to first inspection work", async () => {
  await checkWeeklyRecordSummary("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
