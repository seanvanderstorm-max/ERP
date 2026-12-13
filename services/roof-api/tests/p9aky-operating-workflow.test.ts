import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKY Weekly record summary \u00b7 Unsubmitted material receipts", async () => {
  await checkWeeklyRecordSummary("receipt-draft-open", "draft", null);
});
