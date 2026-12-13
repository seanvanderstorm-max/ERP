import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKQ Weekly record summary \u00b7 Time to queue an authorized supplier order", async () => {
  await checkWeeklyRecordSummary("issue-authorized-to-queued", "authorized", "queued");
});
