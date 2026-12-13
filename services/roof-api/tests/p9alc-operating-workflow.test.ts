import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALC Weekly record summary \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkWeeklyRecordSummary("case-accepted-to-resolved", "accepted", "resolved");
});
