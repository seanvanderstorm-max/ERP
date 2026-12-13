import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJU Weekly record summary \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkWeeklyRecordSummary("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
