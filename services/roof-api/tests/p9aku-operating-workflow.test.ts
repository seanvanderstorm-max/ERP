import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKU Weekly record summary \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkWeeklyRecordSummary("issue-sent-open", "sent", null);
});
