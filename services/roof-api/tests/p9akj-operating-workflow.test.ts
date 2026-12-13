import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKJ Weekly record summary \u00b7 Takeoff processing failures after intake", async () => {
  await checkWeeklyRecordSummary("takeoff-intake-to-failed", "intake", "failed");
});
