import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJY Weekly record summary \u00b7 Time to first recorded proposal view", async () => {
  await checkWeeklyRecordSummary("delivery-sent-to-viewed", "sent", "viewed");
});
