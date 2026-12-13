import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEK Weekly observations \u00b7 Closeouts awaiting independent review", async () => {
  await checkWeekStays("closeout-in-review-open", "in_review", null);
});
