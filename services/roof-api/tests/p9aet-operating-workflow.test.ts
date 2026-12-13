import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AET Weekly observations \u00b7 Cost allocations awaiting approval", async () => {
  await checkWeekStays("allocation-in-review-open", "in_review", null);
});
