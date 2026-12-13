import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKD Weekly record summary \u00b7 Time to accept a recorded contract", async () => {
  await checkWeeklyRecordSummary("contract-recorded-to-accepted", "recorded", "accepted");
});
