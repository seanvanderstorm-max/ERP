import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKF Weekly record summary \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkWeeklyRecordSummary("contract-recorded-open", "recorded", null);
});
