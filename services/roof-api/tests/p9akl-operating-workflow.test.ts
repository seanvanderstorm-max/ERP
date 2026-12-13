import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKL Weekly record summary \u00b7 Unrecovered takeoff failures", async () => {
  await checkWeeklyRecordSummary("takeoff-failed-open", "failed", null);
});
