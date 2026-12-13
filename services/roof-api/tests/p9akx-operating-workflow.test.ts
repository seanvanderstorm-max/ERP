import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKX Weekly record summary \u00b7 Material receipts returned for correction", async () => {
  await checkWeeklyRecordSummary("receipt-in-review-to-draft", "in_review", "draft");
});
