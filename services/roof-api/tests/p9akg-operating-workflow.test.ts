import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKG Weekly record summary \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkWeeklyRecordSummary("contract-accepted-open", "accepted", null);
});
