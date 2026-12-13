import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJS Weekly record summary \u00b7 Time from first field findings to completion", async () => {
  await checkWeeklyRecordSummary("inspection-in-progress-to-completed", "in_progress", "completed");
});
