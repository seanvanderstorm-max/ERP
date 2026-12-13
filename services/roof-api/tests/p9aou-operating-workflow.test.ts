import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOU Weekly record search \u00b7 Material receipts awaiting acceptance", async () => {
  await checkWeeklyRecordSearch("receipt-in-review-open", "in_review", null);
});
