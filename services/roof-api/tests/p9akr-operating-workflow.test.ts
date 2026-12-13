import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKR Weekly record summary \u00b7 Time to record successful supplier dispatch", async () => {
  await checkWeeklyRecordSummary("issue-processing-to-sent", "processing", "sent");
});
