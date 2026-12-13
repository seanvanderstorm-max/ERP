import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOS Weekly record search \u00b7 Material receipts returned for correction", async () => {
  await checkWeeklyRecordSearch("receipt-in-review-to-draft", "in_review", "draft");
});
