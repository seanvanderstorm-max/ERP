import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADH Weekly observations \u00b7 Material receipts returned for correction", async () => {
  await checkWeekStays("receipt-in-review-to-draft", "in_review", "draft");
});
