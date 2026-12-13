import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADO Weekly observations \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkWeekStays("case-in-review-open", "in_review", null);
});
