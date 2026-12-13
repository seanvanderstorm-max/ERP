import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEF Weekly observations \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkWeekStays("punch-in-review-open", "in_review", null);
});
