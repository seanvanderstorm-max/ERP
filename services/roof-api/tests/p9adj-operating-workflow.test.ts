import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADJ Weekly observations \u00b7 Material receipts awaiting acceptance", async () => {
  await checkWeekStays("receipt-in-review-open", "in_review", null);
});
