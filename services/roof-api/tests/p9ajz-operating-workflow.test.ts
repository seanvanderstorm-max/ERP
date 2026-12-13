import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJZ Weekly record summary \u00b7 Time from proposal view to signature", async () => {
  await checkWeeklyRecordSummary("delivery-viewed-to-executed", "viewed", "executed");
});
