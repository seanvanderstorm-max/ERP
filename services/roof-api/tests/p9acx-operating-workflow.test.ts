import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACX Weekly observations \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkWeekStays("order-in-review-to-prepared", "in_review", "prepared");
});
