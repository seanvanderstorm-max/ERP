import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALD Weekly record summary \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkWeeklyRecordSummary("case-accepted-open", "accepted", null);
});
