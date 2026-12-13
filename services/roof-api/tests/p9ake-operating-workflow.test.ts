import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKE Weekly record summary \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkWeeklyRecordSummary("contract-accepted-to-converted", "accepted", "converted");
});
