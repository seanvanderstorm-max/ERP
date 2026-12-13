import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RW Time target review \u00b7 Material receipts returned for correction", async () => {
  await checkTimeTarget("receipt-in-review-to-draft", "in_review", "draft");
});
